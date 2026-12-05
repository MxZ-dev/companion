//! The optional Anthropic API key lives in the OS keychain
//! (macOS Keychain, Windows Credential Manager, Secret Service on Linux).
//! It is never sent back to the webview and never written to pip.json or logs.

const SERVICE: &str = "app.pip.desktop";
const USER: &str = "anthropic-api-key";

fn entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, USER).map_err(|e| e.to_string())
}

pub fn read_api_key() -> Option<String> {
    entry().ok()?.get_password().ok().filter(|k| !k.trim().is_empty())
}

pub fn clear_api_key() -> Result<(), String> {
    match entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
pub fn set_api_key(key: String) -> Result<(), String> {
    let key = key.trim();
    if key.is_empty() {
        return clear_api_key();
    }
    entry()?.set_password(key).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn has_api_key() -> bool {
    read_api_key().is_some()
}

#[tauri::command]
pub fn remove_api_key() -> Result<(), String> {
    clear_api_key()
}
