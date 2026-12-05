//! "Put old-draft.docx in the trash": find the file, confirm with a native dialog,
//! then move it to the OS trash. The confirmation happens here in Rust, so nothing
//! in the webview can skip it.

use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::AppHandle;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

#[derive(Serialize)]
pub struct Found {
    path: String,
    name: String,
    folder: String,
}

fn roots() -> Vec<PathBuf> {
    [dirs::desktop_dir(), dirs::download_dir(), dirs::document_dir(), dirs::home_dir()]
        .into_iter()
        .flatten()
        .collect()
}

fn inside_roots(p: &Path) -> bool {
    let Ok(p) = p.canonicalize() else { return false };
    roots().iter().filter_map(|r| r.canonicalize().ok()).any(|r| p.starts_with(r))
}

/// Look for files whose name contains `name` in Desktop, Downloads, Documents and home (one level deep).
#[tauri::command]
pub fn find_files(name: String) -> Vec<Found> {
    let needle = name.trim().to_lowercase();
    if needle.len() < 2 {
        return vec![];
    }
    let mut out: Vec<Found> = vec![];
    let mut seen = std::collections::HashSet::new();
    for root in roots() {
        let Ok(rd) = std::fs::read_dir(&root) else { continue };
        for e in rd.flatten() {
            let p = e.path();
            let n = e.file_name().to_string_lossy().to_string();
            if n.starts_with('.') || !p.is_file() || !n.to_lowercase().contains(&needle) {
                continue;
            }
            if seen.insert(p.clone()) {
                out.push(Found {
                    path: p.to_string_lossy().into(),
                    name: n,
                    folder: root.file_name().map(|s| s.to_string_lossy().into()).unwrap_or_default(),
                });
            }
            if out.len() >= 5 {
                return out;
            }
        }
    }
    out
}

/// Ask first, then move to trash. Returns false if the user said no.
#[tauri::command]
pub async fn trash_file(app: AppHandle, path: String) -> Result<bool, String> {
    let p = PathBuf::from(&path);
    if !p.is_file() || !inside_roots(&p) {
        return Err("Pip only trashes files in your Desktop, Downloads, Documents or home folder.".into());
    }
    let name = p.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .message(format!("Pip found \"{name}\" in {}.\nYou can restore it from the Trash later.", p.parent().map(|d| d.display().to_string()).unwrap_or_default()))
        .title(format!("Move \"{name}\" to the Trash?"))
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom("Move to Trash".into(), "Keep it".into()))
        .show(move |ok| {
            let _ = tx.send(ok);
        });
    if !rx.await.unwrap_or(false) {
        return Ok(false);
    }
    trash::delete(&p).map_err(|e| e.to_string())?;
    Ok(true)
}

/// Undo the last trash, where the OS lets apps restore (Windows, Linux).
#[tauri::command]
pub fn untrash_file(path: String) -> Result<(), String> {
    #[cfg(any(target_os = "windows", all(unix, not(target_os = "macos"), not(target_os = "ios"), not(target_os = "android"))))]
    {
        let want = PathBuf::from(&path);
        let items = trash::os_limited::list().map_err(|e| e.to_string())?;
        let mut hit: Vec<_> = items.into_iter().filter(|i| i.original_path() == want).collect();
        hit.sort_by_key(|i| i.time_deleted);
        let last = hit.pop().ok_or("I couldn't find it in the Trash.")?;
        trash::os_limited::restore_all([last]).map_err(|e| e.to_string())
    }
    #[cfg(target_os = "macos")]
    {
        let _ = path;
        Err("On macOS, open the Trash and choose Put Back.".into())
    }
}
