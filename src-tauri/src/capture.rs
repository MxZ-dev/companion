//! Screen capture, always checked against the scope the user picked.
//! Shots are kept in memory and dropped right after Pip looks at them,
//! unless the user presses "Save to tab".

use crate::db::Db;
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use image::{imageops::FilterType, DynamicImage, ImageFormat, RgbaImage};
use serde::Serialize;
use std::{collections::HashMap, io::Cursor, sync::Mutex, time::Duration};
use tauri::{AppHandle, Manager, State};

/// What a capture request asks for.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Kind {
    /// A box the user dragged with the snip tool.
    Region,
    /// The window that was in front when the hotkey was pressed.
    Window,
    /// The whole monitor.
    Screen,
}

/// The privacy rule: which captures each scope allows.
/// No scope (setup not finished) allows nothing.
pub fn allowed(scope: Option<&str>, kind: Kind) -> bool {
    match (scope, kind) {
        (None, _) => false,
        (Some("snip"), Kind::Region) => true,
        (Some("window"), Kind::Region | Kind::Window) => true,
        (Some("screen"), _) => true,
        _ => false,
    }
}

#[derive(Default)]
pub struct Shots {
    next: Mutex<u64>,
    pub map: Mutex<HashMap<u64, Vec<u8>>>,
    /// xcap id of the window that was focused when Alt+B was pressed
    pub front_window: Mutex<Option<u32>>,
}

impl Shots {
    fn put(&self, png: Vec<u8>) -> u64 {
        let mut n = self.next.lock().unwrap();
        *n += 1;
        self.map.lock().unwrap().insert(*n, png);
        *n
    }
    pub fn take(&self, id: u64) -> Option<Vec<u8>> {
        self.map.lock().unwrap().remove(&id)
    }
}

#[derive(Serialize)]
pub struct Shot {
    id: u64,
    /// small preview for the UI, as a data URL
    thumb: String,
}

fn check(db: &Db, kind: Kind) -> Result<(), String> {
    let scope = db.setting("scope");
    if allowed(scope.as_str(), kind) {
        Ok(())
    } else {
        Err(match scope.as_str() {
            None => "Pip can't see anything until setup is finished.".into(),
            Some(s) => format!("Your privacy setting ({s}) doesn't let Pip see that."),
        })
    }
}

pub fn png_bytes(img: &DynamicImage) -> Result<Vec<u8>, String> {
    let mut out = Cursor::new(Vec::new());
    img.write_to(&mut out, ImageFormat::Png).map_err(|e| e.to_string())?;
    Ok(out.into_inner())
}

/// Longest side at most `max` px. 1568 is a good size for vision models.
pub fn fit(img: DynamicImage, max: u32) -> DynamicImage {
    if img.width().max(img.height()) <= max {
        img
    } else {
        img.resize(max, max, FilterType::Triangle)
    }
}

pub fn thumb_url(img: &DynamicImage) -> Result<String, String> {
    let t = fit(img.clone(), 320);
    Ok(format!("data:image/png;base64,{}", B64.encode(png_bytes(&t)?)))
}

fn keep(shots: &Shots, img: RgbaImage) -> Result<Shot, String> {
    let img = fit(DynamicImage::ImageRgba8(img), 1568);
    let thumb = thumb_url(&img)?;
    let id = shots.put(png_bytes(&img)?);
    Ok(Shot { id, thumb })
}

/// Remember which window is in front, before Pip's own ask bar takes focus.
pub fn note_front_window(shots: &Shots) {
    let me = std::process::id();
    let id = xcap::Window::all().ok().and_then(|ws| {
        ws.into_iter()
            .find(|w| w.is_focused().unwrap_or(false) && w.pid().unwrap_or(0) != me)
            .and_then(|w| w.id().ok())
    });
    *shots.front_window.lock().unwrap() = id;
}

/// Capture the box the user dragged in the snip overlay.
/// `x, y, w, h` are CSS pixels inside the overlay, which covers one monitor exactly.
#[tauri::command]
pub async fn snip_capture(app: AppHandle, x: f64, y: f64, w: f64, h: f64) -> Result<Shot, String> {
    check(&app.state::<Db>(), Kind::Region)?;
    let win = app.get_webview_window("snip").ok_or("no snip window")?;
    let pos = win.outer_position().map_err(|e| e.to_string())?;
    let size = win.inner_size().map_err(|e| e.to_string())?;
    let scale = win.scale_factor().unwrap_or(1.0);
    let css_w = size.width as f64 / scale;
    win.hide().map_err(|e| e.to_string())?;
    // give the compositor a moment to remove the overlay from the screen
    tokio::time::sleep(Duration::from_millis(180)).await;
    let cx = pos.x + (size.width as i32) / 2;
    let cy = pos.y + (size.height as i32) / 2;
    let full = tokio::task::spawn_blocking(move || {
        xcap::Monitor::from_point(cx, cy).and_then(|m| m.capture_image())
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| format!("Couldn't capture the screen: {e}"))?;
    // the captured image can be in physical or logical pixels depending on the OS, so scale by ratio
    let r = full.width() as f64 / css_w;
    let (ix, iy) = ((x * r).max(0.0) as u32, (y * r).max(0.0) as u32);
    let iw = ((w * r) as u32).min(full.width().saturating_sub(ix)).max(1);
    let ih = ((h * r) as u32).min(full.height().saturating_sub(iy)).max(1);
    let crop = image::imageops::crop_imm(&full, ix, iy, iw, ih).to_image();
    drop(full);
    keep(&app.state::<Shots>(), crop)
}

/// Capture what the current scope allows for a question about "the screen":
/// the front window in window scope, the monitor under the cursor in screen scope.
#[tauri::command]
pub async fn capture_for_question(app: AppHandle) -> Result<Shot, String> {
    let db = app.state::<Db>();
    let scope = db.setting("scope").as_str().unwrap_or("").to_string();
    let kind = if scope == "screen" { Kind::Screen } else { Kind::Window };
    check(&db, kind)?;
    if let Some(ask) = app.get_webview_window("ask") {
        let _ = ask.hide();
    }
    tokio::time::sleep(Duration::from_millis(180)).await;
    let front = *app.state::<Shots>().front_window.lock().unwrap();
    let cursor = app.cursor_position().ok();
    let img = tokio::task::spawn_blocking(move || -> Result<RgbaImage, String> {
        if kind == Kind::Window {
            let id = front.ok_or("I couldn't tell which window you were using.")?;
            let w = xcap::Window::all()
                .map_err(|e| e.to_string())?
                .into_iter()
                .find(|w| w.id().ok() == Some(id))
                .ok_or("That window is gone.")?;
            w.capture_image().map_err(|e| e.to_string())
        } else {
            let (x, y) = cursor.map(|p| (p.x as i32, p.y as i32)).unwrap_or((0, 0));
            let m = xcap::Monitor::from_point(x, y)
                .or_else(|_| xcap::Monitor::all().map(|v| v.into_iter().next().unwrap()))
                .map_err(|e| e.to_string())?;
            m.capture_image().map_err(|e| e.to_string())
        }
    })
    .await
    .map_err(|e| e.to_string())??;
    keep(&app.state::<Shots>(), img)
}

/// Drop a shot without using it (Cancel in the snip bar).
#[tauri::command]
pub fn discard_shot(shots: State<Shots>, id: u64) {
    shots.take(id);
}

/// "Save to tab": write the shot to the app's snips folder and return its file name.
#[tauri::command]
pub fn save_shot(shots: State<Shots>, db: State<Db>, id: u64) -> Result<String, String> {
    let png = shots.take(id).ok_or("That snip already expired.")?;
    let name = format!("snip-{}.png", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0));
    std::fs::write(db.snips_dir().join(&name), png).map_err(|e| e.to_string())?;
    Ok(name)
}

/// Load a saved snip back into memory so it can be sent with a question (Compare).
pub fn load_saved(db: &Db, shots: &Shots, file: &str) -> Result<u64, String> {
    if file.contains(['/', '\\']) || file.contains("..") {
        return Err("bad snip name".into());
    }
    let png = std::fs::read(db.snips_dir().join(file)).map_err(|e| e.to_string())?;
    Ok(shots.put(png))
}

#[tauri::command]
pub fn saved_snip_url(db: State<Db>, file: String) -> Result<String, String> {
    if file.contains(['/', '\\']) || file.contains("..") {
        return Err("bad snip name".into());
    }
    let png = std::fs::read(db.snips_dir().join(&file)).map_err(|e| e.to_string())?;
    let img = image::load_from_memory(&png).map_err(|e| e.to_string())?;
    thumb_url(&img)
}

#[tauri::command]
pub fn delete_saved_snip(db: State<Db>, file: String) -> Result<(), String> {
    if file.contains(['/', '\\']) || file.contains("..") {
        return Err("bad snip name".into());
    }
    let _ = std::fs::remove_file(db.snips_dir().join(file));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nothing_before_setup() {
        for k in [Kind::Region, Kind::Window, Kind::Screen] {
            assert!(!allowed(None, k));
        }
    }

    #[test]
    fn snip_scope_only_allows_regions() {
        assert!(allowed(Some("snip"), Kind::Region));
        assert!(!allowed(Some("snip"), Kind::Window));
        assert!(!allowed(Some("snip"), Kind::Screen));
    }

    #[test]
    fn window_scope_never_sees_whole_screen() {
        assert!(allowed(Some("window"), Kind::Window));
        assert!(allowed(Some("window"), Kind::Region));
        assert!(!allowed(Some("window"), Kind::Screen));
    }

    #[test]
    fn unknown_scope_allows_nothing() {
        assert!(!allowed(Some("everything"), Kind::Region));
    }

    #[test]
    fn fit_keeps_small_and_shrinks_big() {
        let small = DynamicImage::new_rgba8(100, 50);
        assert_eq!(fit(small, 1568).width(), 100);
        let big = DynamicImage::new_rgba8(4000, 1000);
        let f = fit(big, 1568);
        assert_eq!(f.width(), 1568);
        assert!(f.height() <= 1568);
    }
}
