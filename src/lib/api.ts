// One door to the backend. Three backends share it:
// - Tauri: the Rust side of the desktop app.
// - Chrome extension: src/ext/backend.ts, running inside the extension's own frames.
// - Plain browser (tests, design work): a small mock so every window can still be clicked through.

import { invoke } from "@tauri-apps/api/core";
import { emit as tEmit, listen as tListen, type UnlistenFn } from "@tauri-apps/api/event";

export const inTauri = "__TAURI_INTERNALS__" in window;
export const inExt = !inTauri && typeof chrome !== "undefined" && !!chrome.runtime?.id;
/** In the extension, each frame knows which browser tab it lives in (the content script puts it in the URL). */
export const extTab = Number(new URLSearchParams(location.hash.slice(1)).get("tab") ?? -1);

export type Shot = { id: number; thumb: string };
export type Settings = {
  scope: "snip" | "window" | "screen" | null; voice: boolean; askCloud: boolean; sound: boolean; model: string;
  brain: "auto" | "chrome" | "ollama"; voiceName: string; voicePitch: number; voiceRate: number; babble: boolean;
};
export type Rem = { id: number; t: string; due: number; kind: "rem" | "alarm" | "timer"; done: boolean; fired?: boolean };
export type Note = { id: number; t: string; at: number };
export type Snip = { id: number; file: string; label: string; at: number; thumb?: string };
export type AskMsg = { q: string; cloud: boolean; shots?: number[]; files?: string[]; forCompare?: boolean };

const DEFAULTS: Record<string, unknown> = {
  settings: { scope: null, voice: false, askCloud: true, sound: true, model: "", brain: "auto", voiceName: "", voicePitch: 1.55, voiceRate: 1.08, babble: true },
  look: {},
  notes: [],
  rems: [],
  snips: [],
};

/* ---------- browser mock ---------- */
const bc = inTauri || inExt ? null : new BroadcastChannel("pip-mock");
const mockGet = (k: string) => {
  try {
    const v = localStorage.getItem("pipmock." + k);
    return v ? JSON.parse(v) : structuredClone(DEFAULTS[k] ?? null);
  } catch {
    return structuredClone(DEFAULTS[k] ?? null);
  }
};
const mockHandlers: Record<string, (a: any) => unknown> = {
  db_get: (a) => mockGet(a.key),
  db_set: (a) => {
    localStorage.setItem("pipmock." + a.key, JSON.stringify(a.value));
    bc?.postMessage({ event: "pip:data", payload: a.key });
  },
  forget_everything: () => {
    for (const k of ["notes", "rems", "snips", "look"]) localStorage.removeItem("pipmock." + k);
    bc?.postMessage({ event: "pip:data", payload: "all" });
  },
  has_api_key: () => !!localStorage.getItem("pipmock.key"),
  set_api_key: (a) => localStorage.setItem("pipmock.key", a.key),
  remove_api_key: () => localStorage.removeItem("pipmock.key"),
  ollama_status: () => (localStorage.getItem("pipmock.brain") ? { running: true, models: ["gemma3:4b"] } : { running: false, models: [] }),
  install_brain: () => new Promise((r) => setTimeout(() => r(localStorage.setItem("pipmock.brain", "1")), 1500)),
  ask_local: () => Promise.reject("ollama-off"),
  ask_cloud: () => Promise.reject("no-key"),
  snip_capture: () => ({ id: Date.now(), thumb: "" }),
  capture_for_question: () => Promise.reject("Not available in the browser preview."),
  save_shot: () => `mock-${Date.now()}.png`,
  saved_snip_url: () => "",
  find_files: () => [],
  trash_file: () => false,
  shortcut_names: () => ["Alt+B", "Alt+S"],
  shots_from_saved: (a) => a.files.map((_: string, i: number) => i + 1),
};

/* ---------- chrome extension ---------- */
// Events travel as runtime messages tagged with the tab they belong to, so Pip in one tab
// never reacts to another. Web pages can't send or read these messages.
type Listener = (payload: any) => void;
const local = new Map<string, Set<Listener>>();
const GLOBAL_EVENTS = new Set(["pip:data", "pip:onboarded"]);
export const emitLocal = (event: string, payload?: unknown) => local.get(event)?.forEach((cb) => cb(payload));
if (inExt) {
  // tell the content script this frame is listening, so it can send the "open" event
  const label = location.pathname.replace(/^.*\//, "").replace(/\.html$/, "");
  if (extTab >= 0) setTimeout(() => chrome.tabs.sendMessage(extTab, { t: "ready", label }).catch(() => {}), 0);
  chrome.runtime.onMessage.addListener((m: any) => {
    if (m?.t === "ev" && (m.tab === "all" || m.tab === extTab)) emitLocal(m.event, m.payload);
  });
}

export async function call<T = unknown>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  if (inTauri) return invoke<T>(cmd, args);
  if (inExt) return (await import("../ext/backend")).handle(cmd, args) as Promise<T>;
  const h = mockHandlers[cmd];
  return (h ? await h(args) : undefined) as T;
}

export async function on<T>(event: string, cb: (payload: T) => void): Promise<UnlistenFn> {
  if (inTauri) return tListen<T>(event, (e) => cb(e.payload));
  if (inExt) {
    if (!local.has(event)) local.set(event, new Set());
    local.get(event)!.add(cb);
    return () => void local.get(event)!.delete(cb);
  }
  const fn = (m: MessageEvent) => m.data?.event === event && cb(m.data.payload);
  bc!.addEventListener("message", fn);
  return () => bc!.removeEventListener("message", fn);
}

export async function send(event: string, payload?: unknown) {
  if (inTauri) return tEmit(event, payload);
  if (inExt) {
    emitLocal(event, payload);
    return void chrome.runtime.sendMessage({ t: "ev", tab: GLOBAL_EVENTS.has(event) ? "all" : extTab, event, payload }).catch(() => {});
  }
  bc!.postMessage({ event, payload });
}

/* ---------- data helpers ---------- */
export const get = <T>(key: string) => call<T>("db_get", { key });
export const put = (key: string, value: unknown) => call("db_set", { key, value });
export const settings = async () => ({ ...(DEFAULTS.settings as Settings), ...(await get<Settings>("settings")) });
export const saveSettings = async (patch: Partial<Settings>) => put("settings", { ...(await settings()), ...patch });
export const newId = () => Date.now() * 1000 + Math.floor(Math.random() * 1000);

export const esc = (t: unknown) =>
  String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export const hideSelf = (label: string) => call("hide_window", { label });

export const SCOPES: [NonNullable<Settings["scope"]>, string, string][] = inExt
  ? [
      ["snip", "Only what I snip", "Pip sees nothing until you drag a box. Most private."],
      ["window", "This tab", "Only the web page you're looking at, when you ask about it."],
    ]
  : [
      ["snip", "Only what I snip", "Pip sees nothing until you drag a box. Most private."],
      ["window", "One window", "Only the window you were using when you asked."],
      ["screen", "Whole screen", "Pip can look at the whole screen when you ask about it."],
    ];

/** Where the API key lives, in words for the UI. */
export const KEY_HOME = inExt ? "this browser's extension storage" : "your system keychain";
