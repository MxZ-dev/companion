//! Tiny JSON store for settings, notes, reminders and saved-snip metadata.
//! Everything lives in one file in the app data folder and never leaves the machine.

use serde_json::{json, Map, Value};
use std::{fs, path::PathBuf, sync::Mutex};
use tauri::{AppHandle, Emitter, Manager, State};

pub struct Db {
    path: PathBuf,
    data: Mutex<Map<String, Value>>,
}

pub fn defaults() -> Map<String, Value> {
    let v = json!({
        // scope stays null until onboarding is finished: nothing can be captured before that
        "settings": { "scope": null, "voice": false, "askCloud": true, "sound": true, "model": "" },
        "look": {},
        "notes": [],
        "rems": [],
        "snips": []
    });
    v.as_object().cloned().unwrap_or_default()
}

impl Db {
    pub fn load(app: &AppHandle) -> Self {
        let dir = app.path().app_data_dir().unwrap_or_else(|_| PathBuf::from("."));
        let _ = fs::create_dir_all(&dir);
        let path = dir.join("pip.json");
        let mut data = defaults();
        if let Ok(text) = fs::read_to_string(&path) {
            if let Ok(Value::Object(saved)) = serde_json::from_str::<Value>(&text) {
                data.extend(saved);
            }
        }
        Self { path, data: Mutex::new(data) }
    }

    pub fn get(&self, key: &str) -> Value {
        self.data.lock().unwrap().get(key).cloned().unwrap_or(Value::Null)
    }

    pub fn set(&self, key: &str, value: Value) -> Result<(), String> {
        let mut d = self.data.lock().unwrap();
        d.insert(key.to_string(), value);
        let text = serde_json::to_string_pretty(&*d).map_err(|e| e.to_string())?;
        fs::write(&self.path, text).map_err(|e| e.to_string())
    }

    pub fn reset(&self) -> Result<(), String> {
        *self.data.lock().unwrap() = defaults();
        let _ = fs::remove_file(&self.path);
        Ok(())
    }

    pub fn setting(&self, key: &str) -> Value {
        self.get("settings").get(key).cloned().unwrap_or(Value::Null)
    }

    pub fn snips_dir(&self) -> PathBuf {
        let d = self.path.parent().map(|p| p.join("snips")).unwrap_or_default();
        let _ = fs::create_dir_all(&d);
        d
    }
}

#[tauri::command]
pub fn db_get(db: State<Db>, key: String) -> Value {
    db.get(&key)
}

/// Saves one key and tells every Pip window to refresh.
#[tauri::command]
pub fn db_set(app: AppHandle, db: State<Db>, key: String, value: Value) -> Result<(), String> {
    db.set(&key, value)?;
    let _ = app.emit("pip:data", &key);
    Ok(())
}

/// "Forget everything": data file, saved snips and the cloud key.
#[tauri::command]
pub fn forget_everything(app: AppHandle, db: State<Db>) -> Result<(), String> {
    let keep_scope = db.setting("scope");
    let keep = db.get("settings");
    let _ = fs::remove_dir_all(db.snips_dir());
    db.reset()?;
    // keep the user's privacy choices, so Pip does not ask the setup questions again
    let mut s = keep.as_object().cloned().unwrap_or_default();
    s.insert("scope".into(), keep_scope);
    db.set("settings", Value::Object(s))?;
    let _ = crate::keys::clear_api_key();
    let _ = app.emit("pip:data", "all");
    Ok(())
}
