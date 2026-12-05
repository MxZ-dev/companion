//! Pip's brain. Local first: Ollama on this computer.
//! Cloud (Claude) only when the user ticks it for one question; the frontend asks
//! for consent before calling `ask_cloud`.

use crate::{capture::Shots, db::Db, keys};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use futures_util::StreamExt;
use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

pub const OLLAMA: &str = "http://127.0.0.1:11434";
const CLAUDE_URL: &str = "https://api.anthropic.com/v1/messages";
const CLAUDE_MODEL: &str = "claude-opus-5-5";

pub const PERSONA: &str = "You are Pip, a small, friendly desktop buddy that floats at the edge of the user's screen. \
Speak casually and warmly, like a kind friend. Keep replies short: two to four sentences unless the user asks \
for something long (a recited poem, an explanation, steps). Give honest opinions when asked. \
If an image is attached it is a snip of the user's screen: talk about what is in it. \
For relationship or personal questions, be supportive and practical, never preachy. \
Plain text only, no markdown.";

fn images(app: &AppHandle, shot_ids: &[u64]) -> Vec<String> {
    let shots = app.state::<Shots>();
    // take() removes the shot: once Pip has looked, it is gone from memory
    shot_ids.iter().filter_map(|id| shots.take(*id)).map(|png| B64.encode(png)).collect()
}

/// Turn saved snip files into one-off shots (used by Compare).
#[tauri::command]
pub fn shots_from_saved(app: AppHandle, files: Vec<String>) -> Result<Vec<u64>, String> {
    let db = app.state::<Db>();
    let shots = app.state::<Shots>();
    files.iter().map(|f| crate::capture::load_saved(&db, &shots, f)).collect()
}

#[derive(Serialize)]
pub struct OllamaStatus {
    pub running: bool,
    pub models: Vec<String>,
}

#[tauri::command]
pub async fn ollama_status() -> OllamaStatus {
    let res = reqwest::Client::new()
        .get(format!("{OLLAMA}/api/tags"))
        .timeout(std::time::Duration::from_secs(2))
        .send()
        .await;
    match res {
        Ok(r) => {
            let v: Value = r.json().await.unwrap_or(Value::Null);
            let models = v["models"]
                .as_array()
                .map(|a| a.iter().filter_map(|m| m["name"].as_str().map(String::from)).collect())
                .unwrap_or_default();
            OllamaStatus { running: true, models }
        }
        Err(_) => OllamaStatus { running: false, models: vec![] },
    }
}

#[derive(Serialize, Clone)]
struct Token<'a> {
    id: u64,
    text: &'a str,
}

/// Ask the local model. Streams `pip:token` events for the typing effect and returns the full reply.
#[tauri::command]
pub async fn ask_local(app: AppHandle, id: u64, q: String, shots: Vec<u64>) -> Result<String, String> {
    let imgs = images(&app, &shots);
    let model = {
        let m = app.state::<Db>().setting("model");
        m.as_str().filter(|s| !s.is_empty()).map(String::from)
    };
    let model = match model {
        Some(m) => m,
        None => {
            let st = ollama_status().await;
            if !st.running {
                return Err("ollama-off".into());
            }
            pick_model(&st.models, !imgs.is_empty()).ok_or("no-model")?
        }
    };
    let mut user = json!({ "role": "user", "content": q });
    if !imgs.is_empty() {
        user["images"] = json!(imgs);
    }
    let body = json!({
        "model": model,
        "stream": true,
        "messages": [ { "role": "system", "content": PERSONA }, user ]
    });
    let res = reqwest::Client::new()
        .post(format!("{OLLAMA}/api/chat"))
        .json(&body)
        .send()
        .await
        .map_err(|_| "ollama-off".to_string())?;
    if !res.status().is_success() {
        let t = res.text().await.unwrap_or_default();
        return Err(format!("The local model said: {}", t.chars().take(200).collect::<String>()));
    }
    let mut stream = res.bytes_stream();
    let (mut buf, mut full) = (Vec::<u8>::new(), String::new());
    while let Some(chunk) = stream.next().await {
        buf.extend_from_slice(&chunk.map_err(|e| e.to_string())?);
        while let Some(nl) = buf.iter().position(|b| *b == b'\n') {
            let line: Vec<u8> = buf.drain(..=nl).collect();
            if let Ok(v) = serde_json::from_slice::<Value>(&line) {
                if let Some(t) = v["message"]["content"].as_str() {
                    full.push_str(t);
                    let _ = app.emit("pip:token", Token { id, text: t });
                }
            }
        }
    }
    Ok(full)
}

/// Prefer a vision model when there is an image, otherwise any installed model.
pub fn pick_model(models: &[String], need_vision: bool) -> Option<String> {
    const VISION: [&str; 6] = ["qwen2.5vl", "llama3.2-vision", "gemma3", "llava", "minicpm-v", "moondream"];
    let vision = models.iter().find(|m| VISION.iter().any(|v| m.starts_with(v)));
    if need_vision {
        vision.cloned()
    } else {
        vision.or(models.first()).cloned()
    }
}

/// Build the Messages API body. Kept separate so it can be unit tested.
pub fn claude_body(q: &str, imgs: &[String]) -> Value {
    let mut content: Vec<Value> = imgs
        .iter()
        .map(|b| json!({ "type": "image", "source": { "type": "base64", "media_type": "image/png", "data": b } }))
        .collect();
    content.push(json!({ "type": "text", "text": q }));
    json!({
        "model": CLAUDE_MODEL,
        "max_tokens": 2048,
        "system": PERSONA,
        "output_config": { "effort": "low" },
        "fallbacks": "default",
        "messages": [ { "role": "user", "content": content } ]
    })
}

/// Pull the reply text out of a Messages API response.
pub fn claude_text(v: &Value) -> Result<String, String> {
    if v["type"] == "error" {
        return Err(v["error"]["message"].as_str().unwrap_or("Cloud AI error").to_string());
    }
    if v["stop_reason"] == "refusal" {
        return Ok("I can't help with that one, sorry.".into());
    }
    let text: String = v["content"]
        .as_array()
        .map(|a| a.iter().filter(|b| b["type"] == "text").filter_map(|b| b["text"].as_str()).collect::<Vec<_>>().join(""))
        .unwrap_or_default();
    if text.trim().is_empty() { Err("Cloud AI sent an empty reply.".into()) } else { Ok(text) }
}

/// Ask Claude. Only the question and any snips attached to this question are sent.
#[tauri::command]
pub async fn ask_cloud(app: AppHandle, q: String, shots: Vec<u64>) -> Result<String, String> {
    let key = keys::read_api_key().ok_or("no-key")?;
    let imgs = images(&app, &shots);
    let res = reqwest::Client::new()
        .post(CLAUDE_URL)
        .header("x-api-key", key)
        .header("anthropic-version", "2023-06-01")
        .header("anthropic-beta", "server-side-fallback-2026-07-01")
        .json(&claude_body(&q, &imgs))
        .timeout(std::time::Duration::from_secs(120))
        .send()
        .await
        .map_err(|e| format!("Couldn't reach cloud AI: {e}"))?;
    let status = res.status();
    let v: Value = res.json().await.map_err(|e| e.to_string())?;
    if status.as_u16() == 401 {
        return Err("Your API key was rejected. Check it in Privacy.".into());
    }
    claude_text(&v)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn image_goes_before_text() {
        let b = claude_body("what is this?", &["AAAA".into()]);
        let c = b["messages"][0]["content"].as_array().unwrap();
        assert_eq!(c[0]["type"], "image");
        assert_eq!(c[0]["source"]["media_type"], "image/png");
        assert_eq!(c[1]["type"], "text");
        assert_eq!(b["model"], "claude-opus-5-5");
    }

    #[test]
    fn refusal_is_handled() {
        let v = json!({"stop_reason":"refusal","content":[]});
        assert!(claude_text(&v).unwrap().contains("can't help"));
    }

    #[test]
    fn text_blocks_joined() {
        let v = json!({"stop_reason":"end_turn","content":[{"type":"thinking","thinking":""},{"type":"text","text":"Hi "},{"type":"text","text":"there"}]});
        assert_eq!(claude_text(&v).unwrap(), "Hi there");
    }

    #[test]
    fn vision_model_preferred() {
        let m = vec!["llama3.1:8b".to_string(), "qwen2.5vl:7b".to_string()];
        assert_eq!(pick_model(&m, true).unwrap(), "qwen2.5vl:7b");
        assert_eq!(pick_model(&["llama3.1:8b".to_string()], true), None);
        assert_eq!(pick_model(&["llama3.1:8b".to_string()], false).unwrap(), "llama3.1:8b");
    }
}
