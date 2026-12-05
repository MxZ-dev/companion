// The Chrome extension's stand-in for the Rust side. It runs inside the extension's own
// frames (Pip, the tab, the ask bar, the snip overlay, the setup page), so long AI answers
// don't depend on the service worker staying awake. Command names match the Rust ones.

import Anthropic from "@anthropic-ai/sdk";
import { emitLocal, send, extTab } from "../lib/api";
import { fireDueNow } from "./remind";
import { nanoStatus, nanoDownload, nanoAsk } from "./nano";
import { allowed, chooseBrain, type Brain, pickModel, claudeBody, claudeText, ollamaLines, type Kind } from "./logic";

const L = chrome.storage.local, S = chrome.storage.session;
const DEFAULTS: Record<string, unknown> = {
  settings: { scope: null, voice: false, askCloud: true, sound: true, model: "", brain: "auto", voiceName: "", voicePitch: 1.55, voiceRate: 1.08, babble: true },
  look: {}, notes: [], rems: [], snips: [],
};

/* ---------- storage ---------- */
export const dbGet = async (key: string) => {
  const v = (await L.get("db:" + key))["db:" + key];
  return v ?? structuredClone(DEFAULTS[key] ?? null);
};
const dbSet = async (key: string, value: unknown) => {
  await L.set({ ["db:" + key]: value });
  void send("pip:data", key);
};
const scope = async () => ((await dbGet("settings")) as { scope: string | null }).scope;

/* ---------- windows: the content script in this tab plays the window manager ---------- */
const win = (cmd: string, args: Record<string, unknown> = {}) =>
  extTab >= 0 ? chrome.tabs.sendMessage(extTab, { t: "win", cmd, args }).catch(() => undefined) : Promise.resolve(undefined);
const WINDOW_CMDS = new Set(["show_ask", "show_snip", "open_tab", "close_tab", "toggle_tab", "dock_pip", "set_hit_rects", "move_pip", "release_pointer"]);

/* ---------- shots: kept in session storage (memory only), dropped once used ---------- */
type ShotOut = { id: number; thumb: string };
const blobToDataUrl = async (b: Blob) => {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${b.type};base64,${btoa(bin)}`;
};
const draw = async (bmp: ImageBitmap, sx: number, sy: number, sw: number, sh: number, max: number, type = "image/png") => {
  const k = Math.min(1, max / Math.max(sw, sh));
  const c = new OffscreenCanvas(Math.max(1, Math.round(sw * k)), Math.max(1, Math.round(sh * k)));
  c.getContext("2d")!.drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return blobToDataUrl(await c.convertToBlob(type === "image/png" ? { type } : { type, quality: 0.8 }));
};
const keepShot = async (png: string): Promise<ShotOut> => {
  const id = Date.now() * 100 + Math.floor(Math.random() * 100);
  await S.set({ ["shot:" + id]: png });
  const bmp = await createImageBitmap(await (await fetch(png)).blob());
  const thumb = await draw(bmp, 0, 0, bmp.width, bmp.height, 360, "image/jpeg");
  bmp.close();
  return { id, thumb };
};
const takeShots = async (ids: number[]) => {
  const keys = ids.map((i) => "shot:" + i);
  const got = await S.get(keys);
  await S.remove(keys);
  return keys.map((k) => got[k] as string | undefined).filter((v): v is string => !!v).map((u) => u.split(",")[1]);
};
const check = async (kind: Kind) => {
  const sc = await scope();
  if (allowed(sc, kind)) return;
  throw sc ? `Your privacy setting (${sc === "window" ? "this tab" : sc}) doesn't let Pip see that.` : "Pip can't see anything until setup is finished.";
};
const captureTab = async () => {
  const tab = await chrome.tabs.get(extTab);
  return chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
};

/* ---------- Ollama (on this computer, or in the Chromebook's Linux container) ---------- */
const OLLAMA = ["http://127.0.0.1:11434", "http://localhost:11434", "http://penguin.linux.test:11434"];
let ollamaBase = "";
const ollamaStatus = async () => {
  for (const base of ollamaBase ? [ollamaBase, ...OLLAMA] : OLLAMA) {
    try {
      const r = await fetch(base + "/api/tags", { signal: AbortSignal.timeout(1500) });
      // Chrome only sends its origin on some requests, and Ollama only blocks requests that carry
      // one. Answering uses POST, which always does, so check with a POST too.
      const probe = await fetch(base + "/api/tags", { method: "POST", signal: AbortSignal.timeout(1500) }).catch(() => null);
      if (r.status === 403 || probe?.status === 403) return { running: true, models: [] as string[], blocked: true };
      const v = await r.json();
      ollamaBase = base;
      return { running: true, models: ((v.models ?? []) as { name: string }[]).map((m) => m.name), blocked: false };
    } catch { /* try the next address */ }
  }
  return { running: false, models: [] as string[], blocked: false };
};

const PERSONA = "You are Pip, a small, friendly buddy that floats at the edge of the user's browser. " +
  "Speak casually and warmly, like a kind friend. Keep replies short: two to four sentences unless the user asks " +
  "for something long (a recited poem, an explanation, steps). Give honest opinions when asked. " +
  "If an image is attached it is a snip of the user's screen: talk about what is in it. " +
  "For relationship or personal questions, be supportive and practical, never preachy. Plain text only, no markdown.";

const askLocal = async (id: number, q: string, shots: number[]) => {
  const imgs = await takeShots(shots);
  const S = (await dbGet("settings")) as { model?: string; brain?: Brain };
  const [nano, st] = await Promise.all([nanoStatus(), ollamaStatus()]);
  const brain = chooseBrain(nano, st, imgs.length > 0, S.brain);
  if (brain === "nano") return nanoAsk(PERSONA, q, imgs, (t) => emitLocal("pip:token", { id, text: t }));
  if (brain !== "ollama") throw brain;
  const chosen = S.model || pickModel(st.models, imgs.length > 0)!;
  const res = await fetch(ollamaBase + "/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: chosen, stream: true, messages: [{ role: "system", content: PERSONA }, { role: "user", content: q, ...(imgs.length ? { images: imgs } : {}) }] }),
  }).catch(() => { throw "ollama-off"; });
  if (res.status === 403) throw "ollama-origin";
  if (!res.ok) throw `The local model said: ${(await res.text()).slice(0, 200)}`;
  const reader = res.body!.getReader(), dec = new TextDecoder();
  let buf = "", full = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const [lines, rest] = ollamaLines(buf);
    buf = rest;
    for (const t of lines) { full += t; emitLocal("pip:token", { id, text: t }); }
  }
  return full;
};

const askCloud = async (q: string, shots: number[]) => {
  const key = (await L.get("apikey")).apikey as string | undefined;
  if (!key) throw "no-key";
  const imgs = await takeShots(shots);
  const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true, timeout: 120_000, maxRetries: 1 });
  try {
    const msg = await client.beta.messages.create(claudeBody(q, imgs, PERSONA));
    return claudeText(msg);
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw "Your API key was rejected. Check it in Privacy.";
    if (e instanceof Anthropic.APIError) throw `Cloud AI error: ${e.message}`;
    throw `Couldn't reach cloud AI: ${e}`;
  }
};

/* ---------- the command table ---------- */
type Args = Record<string, any>;
const H: Record<string, (a: Args) => unknown> = {
  db_get: (a) => dbGet(a.key),
  db_set: (a) => dbSet(a.key, a.value),
  forget_everything: async () => {
    const all = await L.get(null);
    await L.remove(Object.keys(all).filter((k) => k.startsWith("snip:") || k === "apikey" || (k.startsWith("db:") && k !== "db:settings")));
    void send("pip:data", "all");
  },
  has_api_key: async () => !!(await L.get("apikey")).apikey,
  set_api_key: async (a) => {
    const k = String(a.key).trim();
    if (!k.startsWith("sk-")) throw "That doesn't look like an Anthropic API key.";
    await L.set({ apikey: k });
  },
  remove_api_key: () => L.remove("apikey"),
  ollama_status: ollamaStatus,
  brain_status: async () => ({ nano: await nanoStatus(), ollama: await ollamaStatus() }),
  // must come straight from a click: Chrome only starts the download for a user action
  brain_download: () => nanoDownload((f) => emitLocal("pip:brain-progress", f)),
  ask_local: (a) => askLocal(a.id, a.q, a.shots ?? []),
  ask_cloud: (a) => askCloud(a.q, a.shots ?? []),

  snip_capture: async (a) => {
    await check("region");
    // the overlay is a frame on the page, so hide it before the picture is taken
    await win("hide_for_capture");
    let png: string;
    try { png = await captureTab(); } finally { void win("capture_done"); }
    const bmp = await createImageBitmap(await (await fetch(png)).blob());
    const r = bmp.width / innerWidth;
    const x = Math.max(0, a.x * r), y = Math.max(0, a.y * r);
    const out = await draw(bmp, x, y, Math.min(a.w * r, bmp.width - x), Math.min(a.h * r, bmp.height - y), 1568);
    bmp.close();
    return keepShot(out);
  },
  capture_for_question: async () => {
    await check("window");
    await win("hide_for_capture");
    let png: string;
    try { png = await captureTab(); } finally { void win("capture_done"); }
    const bmp = await createImageBitmap(await (await fetch(png)).blob());
    const out = await draw(bmp, 0, 0, bmp.width, bmp.height, 1568);
    bmp.close();
    return keepShot(out);
  },
  discard_shot: (a) => S.remove("shot:" + a.id),
  save_shot: async (a) => {
    const k = "shot:" + a.id, png = (await S.get(k))[k] as string | undefined;
    if (!png) throw "That snip is gone.";
    const file = `snip-${Date.now()}.png`;
    await L.set({ ["snip:" + file]: png });
    await S.remove(k);
    return file;
  },
  saved_snip_url: async (a) => ((await L.get("snip:" + a.file))["snip:" + a.file] as string) ?? "",
  delete_saved_snip: (a) => L.remove("snip:" + a.file),
  shots_from_saved: async (a) => {
    const out: number[] = [];
    for (const f of a.files as string[]) {
      const png = (await L.get("snip:" + f))["snip:" + f] as string | undefined;
      if (!png) throw "A saved snip is missing.";
      out.push((await keepShot(png)).id);
    }
    return out;
  },

  fire_due: fireDueNow,
  find_files: () => [],
  trash_file: () => { throw "I can't touch your files from Chrome. Pip's desktop app can do that."; },
  shortcut_names: async () => {
    const cmds = await chrome.commands.getAll();
    const k = (n: string) => cmds.find((c) => c.name === n)?.shortcut || "not set";
    return [k("ask"), k("snip")];
  },
  show_onboard: () => chrome.runtime.sendMessage({ t: "open_onboard" }),
  hide_window: async (a) => {
    if (a.label === "onboard") { const t = await chrome.tabs.getCurrent(); if (t?.id) await chrome.tabs.remove(t.id); return; }
    return win("hide_window", a);
  },
};

export async function handle(cmd: string, args: Args): Promise<unknown> {
  if (WINDOW_CMDS.has(cmd)) return win(cmd, args);
  const h = H[cmd];
  if (!h) return undefined;
  return h(args);
}
