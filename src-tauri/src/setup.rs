//! Pip sets up its own brain, after the user says yes: installs Ollama from ollama.com,
//! starts it, and downloads a small model that can look at pictures. Progress goes out as
//! `pip:brain-setup` events so the setup page and Pip's tab can show a bar.

use crate::ai::{ollama_status, OLLAMA};
use futures_util::StreamExt;
use serde::Serialize;
use serde_json::{json, Value};
use std::{path::PathBuf, process::Command, time::Duration};
use tauri::{AppHandle, Emitter};
use tokio::io::AsyncWriteExt;

/// Small enough for most laptops, and it can see snips.
pub const BRAIN_MODEL: &str = "gemma3:4b";

#[derive(Serialize, Clone)]
struct Progress {
    stage: &'static str,
    /// 0..1, or None while a step has no measurable progress
    f: Option<f64>,
}

fn tell(app: &AppHandle, stage: &'static str, f: Option<f64>) {
    let _ = app.emit("pip:brain-setup", Progress { stage, f });
}

static BUSY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[tauri::command]
pub async fn install_brain(app: AppHandle) -> Result<(), String> {
    use std::sync::atomic::Ordering;
    if BUSY.swap(true, Ordering::SeqCst) {
        return Err("I'm already setting it up. Hang on!".into());
    }
    let r = setup(&app).await;
    BUSY.store(false, Ordering::SeqCst);
    r
}

async fn setup(app: &AppHandle) -> Result<(), String> {
    let app = app.clone();
    if !ollama_status().await.running {
        tell(&app, "start", None);
        if !start_ollama() {
            install_ollama(&app).await?;
            tell(&app, "start", None);
            start_ollama();
        }
        wait_running().await?;
    }
    let st = ollama_status().await;
    if crate::ai::pick_model(&st.models, true).is_none() {
        pull(&app, BRAIN_MODEL).await?;
    }
    tell(&app, "done", Some(1.0));
    Ok(())
}

async fn wait_running() -> Result<(), String> {
    for _ in 0..90 {
        if ollama_status().await.running {
            return Ok(());
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
    Err("Ollama was installed but didn't start. Try opening the Ollama app once.".into())
}

/// Download a file with progress. Returns its path in the temp folder.
async fn download(app: &AppHandle, url: &str, name: &str) -> Result<PathBuf, String> {
    let res = reqwest::Client::new()
        .get(url)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| format!("Couldn't download Ollama: {e}"))?;
    let total = res.content_length().unwrap_or(0) as f64;
    let path = std::env::temp_dir().join(name);
    let mut file = tokio::fs::File::create(&path).await.map_err(|e| e.to_string())?;
    let (mut got, mut stream) = (0f64, res.bytes_stream());
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| format!("The download stopped: {e}"))?;
        file.write_all(&chunk).await.map_err(|e| e.to_string())?;
        got += chunk.len() as f64;
        if total > 0.0 {
            tell(app, "download", Some(got / total));
        }
    }
    file.flush().await.map_err(|e| e.to_string())?;
    Ok(path)
}

fn run(cmd: &mut Command) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let out = cmd.output().map_err(|e| e.to_string())?;
    if out.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().chars().take(300).collect())
    }
}

/* ---------- macOS: the Ollama app, unzipped into Applications ---------- */
#[cfg(target_os = "macos")]
async fn install_ollama(app: &AppHandle) -> Result<(), String> {
    let zip = download(app, "https://ollama.com/download/Ollama-darwin.zip", "Ollama-darwin.zip").await?;
    tell(app, "install", None);
    let user_apps = dirs::home_dir().ok_or("No home folder")?.join("Applications");
    let ok = run(Command::new("ditto").args(["-x", "-k"]).arg(&zip).arg("/Applications")).is_ok() || {
        let _ = std::fs::create_dir_all(&user_apps);
        run(Command::new("ditto").args(["-x", "-k"]).arg(&zip).arg(&user_apps)).is_ok()
    };
    let _ = std::fs::remove_file(&zip);
    if ok { Ok(()) } else { Err("Couldn't put Ollama in your Applications folder.".into()) }
}
#[cfg(target_os = "macos")]
fn start_ollama() -> bool {
    run(Command::new("open").args(["-g", "-a", "Ollama"])).is_ok()
}

/* ---------- Windows: Ollama's own installer, run quietly for this user (no admin needed) ---------- */
#[cfg(windows)]
async fn install_ollama(app: &AppHandle) -> Result<(), String> {
    let exe = download(app, "https://ollama.com/download/OllamaSetup.exe", "OllamaSetup.exe").await?;
    tell(app, "install", None);
    let r = tokio::task::spawn_blocking(move || {
        let r = run(Command::new(&exe).args(["/SP-", "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"]));
        let _ = std::fs::remove_file(&exe);
        r
    })
    .await
    .map_err(|e| e.to_string())?;
    r.map_err(|e| format!("The Ollama installer didn't finish: {e}"))
}
#[cfg(windows)]
fn start_ollama() -> bool {
    let Some(local) = dirs::data_local_dir() else { return false };
    let app = local.join("Programs").join("Ollama").join("ollama app.exe");
    app.exists() && Command::new(app).spawn().is_ok()
}

/* ---------- Linux: Ollama's install script, run with the system's password prompt ---------- */
#[cfg(all(unix, not(target_os = "macos")))]
async fn install_ollama(app: &AppHandle) -> Result<(), String> {
    let script = download(app, "https://ollama.com/install.sh", "ollama-install.sh").await?;
    tell(app, "install", None);
    // the script unpacks a .tar.zst, so make sure zstd is there first
    let wrapper = format!(
        "command -v zstd >/dev/null || apt-get install -y zstd || dnf install -y zstd || pacman -S --noconfirm zstd || zypper -n install zstd; sh '{}'",
        script.display()
    );
    let r = tokio::task::spawn_blocking(move || run(Command::new("pkexec").args(["sh", "-c", &wrapper])))
        .await
        .map_err(|e| e.to_string())?;
    let _ = std::fs::remove_file(&script);
    r.map_err(|e| {
        if e.is_empty() { "The install was cancelled.".into() } else { format!("The install didn't finish: {e}") }
    })
}
#[cfg(all(unix, not(target_os = "macos")))]
fn start_ollama() -> bool {
    // the install script sets up a service; if Ollama is installed without one, run it ourselves
    which("ollama") && Command::new("ollama").arg("serve").stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).spawn().is_ok()
}
#[cfg(all(unix, not(target_os = "macos")))]
fn which(bin: &str) -> bool {
    std::env::var_os("PATH").is_some_and(|p| std::env::split_paths(&p).any(|d| d.join(bin).is_file()))
}

/// Download a model through Ollama's API, reporting progress.
async fn pull(app: &AppHandle, model: &str) -> Result<(), String> {
    tell(app, "model", Some(0.0));
    let res = reqwest::Client::new()
        .post(format!("{OLLAMA}/api/pull"))
        .json(&json!({ "model": model, "stream": true }))
        .send()
        .await
        .map_err(|e| format!("Couldn't reach Ollama: {e}"))?;
    let mut stream = res.bytes_stream();
    let mut buf = Vec::<u8>::new();
    while let Some(chunk) = stream.next().await {
        buf.extend_from_slice(&chunk.map_err(|e| format!("The model download stopped: {e}"))?);
        while let Some(nl) = buf.iter().position(|b| *b == b'\n') {
            let line: Vec<u8> = buf.drain(..=nl).collect();
            let Ok(v) = serde_json::from_slice::<Value>(&line) else { continue };
            if let Some(f) = pull_fraction(&v) {
                tell(app, "model", Some(f));
            }
            if let Some(e) = v["error"].as_str() {
                return Err(format!("Ollama couldn't download the model: {e}"));
            }
        }
    }
    Ok(())
}

/// Ollama reports `{status, total, completed}` per layer; the big layer is what matters.
pub fn pull_fraction(v: &Value) -> Option<f64> {
    let (t, c) = (v["total"].as_f64()?, v["completed"].as_f64().unwrap_or(0.0));
    (t > 50_000_000.0).then(|| (c / t).clamp(0.0, 1.0))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pull_progress_follows_the_big_layer() {
        assert_eq!(pull_fraction(&json!({"status": "pulling manifest"})), None);
        assert_eq!(pull_fraction(&json!({"status": "pulling x", "total": 1000, "completed": 10})), None);
        assert_eq!(pull_fraction(&json!({"total": 200_000_000.0, "completed": 50_000_000.0})), Some(0.25));
    }
}
