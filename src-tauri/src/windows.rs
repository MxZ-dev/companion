//! Window placement, click-through, hotkeys and the tray menu.

use crate::{capture, db::Db};
use std::sync::Mutex;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewWindow,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

pub const ASK_KEY: &str = "Alt+B";
pub const SNIP_KEY: &str = "Alt+S";

/// Rectangles (CSS px inside the pip window) that should catch the mouse.
/// Everywhere else the pip window lets clicks fall through to the apps below.
#[derive(Default)]
pub struct HitRects(pub Mutex<Vec<[f64; 4]>>);

fn win(app: &AppHandle, label: &str) -> Option<WebviewWindow> {
    app.get_webview_window(label)
}

/// Work area (no taskbar/dock) of the monitor the window is on, in physical px.
fn work_area(w: &WebviewWindow) -> Option<(i32, i32, i32, i32)> {
    let m = w.current_monitor().ok().flatten().or_else(|| w.primary_monitor().ok().flatten())?;
    let a = m.work_area();
    Some((a.position.x, a.position.y, a.size.width as i32, a.size.height as i32))
}

/// Put Pip's window against the right edge of the screen, a bit below the middle.
#[tauri::command]
pub fn dock_pip(app: AppHandle) {
    let Some(w) = win(&app, "pip") else { return };
    let Some((x, y, aw, ah)) = work_area(&w) else { return };
    let Ok(size) = w.outer_size() else { return };
    let px = x + aw - size.width as i32;
    let py = y + ((ah - size.height as i32) as f64 * 0.78) as i32;
    let _ = w.set_position(PhysicalPosition::new(px, py.max(y)));
    let _ = app.emit_to("pip", "pip:docked", ());
}

#[tauri::command]
pub fn open_tab(app: AppHandle, section: Option<String>) {
    let (Some(p), Some(t)) = (win(&app, "pip"), win(&app, "tab")) else { return };
    let (Ok(pp), Ok(ps), Ok(ts)) = (p.outer_position(), p.outer_size(), t.outer_size()) else { return };
    let scale = p.scale_factor().unwrap_or(1.0);
    let (ax, ay, aw, ah) = work_area(&p).unwrap_or((0, 0, 1920, 1080));
    // tab sits left of Pip's body (which lives in the right ~150 css px of its window)
    let right = pp.x + ps.width as i32 - (150.0 * scale) as i32;
    let x = (right - ts.width as i32).clamp(ax + 8, ax + aw - ts.width as i32);
    let y = (pp.y + ps.height as i32 - ts.height as i32).clamp(ay + 8, (ay + ah - ts.height as i32).max(ay));
    let _ = t.set_position(PhysicalPosition::new(x, y));
    let _ = t.show();
    let _ = t.set_focus();
    let _ = app.emit_to("tab", "pip:tab-section", section);
    let _ = app.emit_to("pip", "pip:tab", true);
}

#[tauri::command]
pub fn close_tab(app: AppHandle) {
    if let Some(t) = win(&app, "tab") {
        let _ = t.hide();
    }
    let _ = app.emit_to("pip", "pip:tab", false);
}

#[tauri::command]
pub fn toggle_tab(app: AppHandle) {
    let open = win(&app, "tab").and_then(|t| t.is_visible().ok()).unwrap_or(false);
    if open { close_tab(app) } else { open_tab(app, None) }
}

fn center_on_cursor_monitor(app: &AppHandle, w: &WebviewWindow, top_frac: f64) {
    let pos = app.cursor_position().ok();
    let m = pos
        .and_then(|p| app.monitor_from_point(p.x, p.y).ok().flatten())
        .or_else(|| w.primary_monitor().ok().flatten());
    let (Some(m), Ok(size)) = (m, w.outer_size()) else { return };
    let a = m.work_area();
    let x = a.position.x + (a.size.width as i32 - size.width as i32) / 2;
    let y = a.position.y + ((a.size.height as i32 - size.height as i32) as f64 * top_frac) as i32;
    let _ = w.set_position(PhysicalPosition::new(x, y));
}

fn onboarded(app: &AppHandle) -> bool {
    !app.state::<Db>().setting("scope").is_null()
}

#[tauri::command]
pub fn show_ask(app: AppHandle) {
    if !onboarded(&app) {
        return show_onboard(app);
    }
    let Some(w) = win(&app, "ask") else { return };
    if w.is_visible().unwrap_or(false) {
        let _ = w.hide();
        let _ = app.emit_to("pip", "pip:mode", "rest");
        return;
    }
    capture::note_front_window(&app.state::<capture::Shots>());
    center_on_cursor_monitor(&app, &w, 0.22);
    let _ = w.show();
    let _ = w.set_focus();
    let _ = app.emit_to("ask", "pip:ask-open", ());
    let _ = app.emit_to("pip", "pip:mode", "listening");
}

#[tauri::command]
pub fn show_snip(app: AppHandle, q: Option<String>) {
    if !onboarded(&app) {
        return show_onboard(app);
    }
    let Some(w) = win(&app, "snip") else { return };
    if let Some(a) = win(&app, "ask") {
        let _ = a.hide();
    }
    let pos = app.cursor_position().ok();
    let m = pos
        .and_then(|p| app.monitor_from_point(p.x, p.y).ok().flatten())
        .or_else(|| w.primary_monitor().ok().flatten());
    if let Some(m) = m {
        let _ = w.set_position(*m.position());
        let _ = w.set_size(PhysicalSize::new(m.size().width, m.size().height));
    }
    let _ = w.show();
    let _ = w.set_focus();
    let _ = app.emit_to("snip", "pip:snip-open", q.unwrap_or_default());
    let _ = app.emit_to("pip", "pip:mode", "listening");
}

#[tauri::command]
pub fn show_onboard(app: AppHandle) {
    let Some(w) = win(&app, "onboard") else { return };
    center_on_cursor_monitor(&app, &w, 0.4);
    let _ = w.show();
    let _ = w.set_focus();
    let _ = app.emit_to("onboard", "pip:onboard-open", ());
}

#[tauri::command]
pub fn hide_window(app: AppHandle, label: String) {
    if let Some(w) = win(&app, &label) {
        let _ = w.hide();
    }
}

#[tauri::command]
pub fn set_hit_rects(rects: tauri::State<HitRects>, list: Vec<[f64; 4]>) {
    *rects.0.lock().unwrap() = list;
}

#[tauri::command]
pub fn shortcut_names() -> (String, String) {
    (ASK_KEY.into(), SNIP_KEY.into())
}

/// Click-through: poll the cursor and let clicks pass unless it is over Pip or its bubble.
pub fn start_click_through(app: AppHandle) {
    std::thread::spawn(move || {
        let mut ignoring: Option<bool> = None;
        loop {
            std::thread::sleep(std::time::Duration::from_millis(60));
            let Some(w) = win(&app, "pip") else { continue };
            let (Ok(c), Ok(p)) = (app.cursor_position(), w.outer_position()) else { continue };
            let s = w.scale_factor().unwrap_or(1.0);
            let (lx, ly) = ((c.x - p.x as f64) / s, (c.y - p.y as f64) / s);
            let over = app
                .state::<HitRects>()
                .0
                .lock()
                .unwrap()
                .iter()
                .any(|[x, y, w, h]| lx >= *x && lx <= x + w && ly >= *y && ly <= y + h);
            let want = !over;
            if ignoring != Some(want) {
                let _ = w.set_ignore_cursor_events(want);
                ignoring = Some(want);
            }
        }
    });
}

pub fn register_shortcuts(app: &AppHandle) {
    let gs = app.global_shortcut();
    let ok_ask = gs
        .on_shortcut(ASK_KEY, |app, _, e| {
            if e.state == ShortcutState::Pressed {
                show_ask(app.clone());
            }
        })
        .is_ok();
    let ok_snip = gs
        .on_shortcut(SNIP_KEY, |app, _, e| {
            if e.state == ShortcutState::Pressed {
                show_snip(app.clone(), None);
            }
        })
        .is_ok();
    if !(ok_ask && ok_snip) {
        // common on Wayland: tell the user to use the tray menu instead
        let _ = app.emit_to("pip", "pip:no-hotkeys", ());
    }
}

pub fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let ask = MenuItem::with_id(app, "ask", format!("Ask Pip ({ASK_KEY})"), true, None::<&str>)?;
    let snip = MenuItem::with_id(app, "snip", format!("Snip and ask ({SNIP_KEY})"), true, None::<&str>)?;
    let tab = MenuItem::with_id(app, "tab", "Open Pip's tab", true, None::<&str>)?;
    let dock = MenuItem::with_id(app, "dock", "Dock Pip to the edge", true, None::<&str>)?;
    let setup = MenuItem::with_id(app, "setup", "Setup and privacy...", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Pip", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&ask, &snip, &tab, &dock, &sep, &setup, &quit])?;
    let mut tray = TrayIconBuilder::with_id("pip").menu(&menu).tooltip("Pip").on_menu_event(|app, e| {
        match e.id().as_ref() {
            "ask" => show_ask(app.clone()),
            "snip" => show_snip(app.clone(), None),
            "tab" => open_tab(app.clone(), None),
            "dock" => dock_pip(app.clone()),
            "setup" => show_onboard(app.clone()),
            "quit" => app.exit(0),
            _ => {}
        }
    });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}
