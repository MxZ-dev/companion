mod ai;
mod capture;
mod db;
mod files;
mod keys;
mod setup;
mod windows;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            windows::show_ask(app.clone());
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(capture::Shots::default())
        .manage(windows::HitRects::default())
        .setup(|app| {
            let handle = app.handle().clone();
            app.manage(db::Db::load(&handle));
            windows::build_tray(&handle)?;
            windows::register_shortcuts(&handle);
            windows::dock_pip(handle.clone());
            windows::start_click_through(handle.clone());
            if app.state::<db::Db>().setting("scope").is_null() {
                windows::show_onboard(handle);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db::db_get,
            db::db_set,
            db::forget_everything,
            keys::set_api_key,
            keys::has_api_key,
            keys::remove_api_key,
            capture::snip_capture,
            capture::capture_for_question,
            capture::discard_shot,
            capture::save_shot,
            capture::saved_snip_url,
            capture::delete_saved_snip,
            ai::ollama_status,
            setup::install_brain,
            ai::ask_local,
            ai::ask_cloud,
            ai::shots_from_saved,
            files::find_files,
            files::trash_file,
            files::untrash_file,
            windows::dock_pip,
            windows::open_tab,
            windows::close_tab,
            windows::toggle_tab,
            windows::show_ask,
            windows::show_snip,
            windows::show_onboard,
            windows::hide_window,
            windows::set_hit_rects,
            windows::shortcut_names,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Pip");
}
