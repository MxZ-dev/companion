// Pure pieces of the Chrome extension backend, kept apart so they can be unit tested.
// They mirror the Rust versions in src-tauri/src/capture.rs and ai.rs.

import type { Rem } from "../lib/api";

export type Kind = "region" | "window";

/** The privacy rule. No scope (setup not finished) allows nothing. "window" means the current tab. */
export const allowed = (scope: string | null | undefined, kind: Kind) =>
  scope === "snip" ? kind === "region" : scope === "window" || scope === "screen";

const VISION = ["qwen2.5vl", "llama3.2-vision", "gemma3", "llava", "minicpm-v", "moondream"];
/** Prefer a vision model when there is an image, otherwise any installed model. */
export const pickModel = (models: string[], needVision: boolean) => {
  const vision = models.find((m) => VISION.some((v) => m.startsWith(v)));
  return needVision ? vision : vision ?? models[0];
};

/** The Messages API request. Images go before the text. */
export const claudeBody = (q: string, imgs: string[], system: string) => ({
  model: "claude-opus-5-5",
  max_tokens: 2048,
  system,
  betas: ["server-side-fallback-2026-07-01"],
  fallbacks: "default" as const,
  output_config: { effort: "low" as const },
  messages: [{
    role: "user" as const,
    content: [
      ...imgs.map((data) => ({ type: "image" as const, source: { type: "base64" as const, media_type: "image/png" as const, data } })),
      { type: "text" as const, text: q },
    ],
  }],
});

/** Pull the reply out of a Messages API response. */
export const claudeText = (m: { stop_reason?: string | null; content: { type: string; text?: string }[] }) => {
  if (m.stop_reason === "refusal") return "I can't help with that one, sorry.";
  const text = m.content.filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
  if (!text.trim()) throw "Cloud AI sent an empty reply.";
  return text;
};

/** Split Ollama's streamed NDJSON into text pieces, returning what's left of an unfinished line. */
export const ollamaLines = (buf: string): [string[], string] => {
  const parts = buf.split("\n"), rest = parts.pop() ?? "", out: string[] = [];
  for (const line of parts) {
    try { const t = JSON.parse(line)?.message?.content; if (t) out.push(t); } catch { /* skip a broken line */ }
  }
  return [out, rest];
};

/** Reminders that are due now: timers disappear once they ring, the rest are marked as rung. */
export const fireDue = (rems: Rem[], now = Date.now()) => {
  const due = rems.filter((r) => !r.done && !r.fired && r.due <= now);
  const left = rems.filter((r) => !(r.kind === "timer" && due.includes(r))).map((r) => (due.includes(r) ? { ...r, fired: true } : r));
  return { due, left };
};

export const dingLine = (r: Rem) =>
  r.kind === "timer" ? `Ding! Your ${r.t} is done.` : r.kind === "alarm" ? "Wakey wakey! Your alarm is ringing." : `Reminder: ${r.t}`;
