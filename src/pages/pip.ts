// The floating character: state, speech bubble, effects, reminders and the request router.

import "../styles/base.css";
import { DEF, figSvg } from "../character/draw.js";
import { particles } from "../fx/particles";
import { play, setSound, babble } from "../fx/sound";
import { speak as voiceSpeak } from "../fx/voice";
import { understand, fmtDuration, fmtWhen } from "../lib/brain";
import { call, on, send, get, put, settings, newId, inTauri, inExt, KEY_HOME, type AskMsg, type Rem, type Note, type Settings, type Shot } from "../lib/api";

type State = "idle" | "thinking" | "talking" | "excited" | "happy" | "sleepy" | "listening" | "peeking" | "teaching";
type Action = { label: string; run: () => void };

const $ = (id: string) => document.getElementById(id)!;
const fig = $("fig"), bubble = $("bubble"), btxt = $("btxt"), acts = $("acts");
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

let look: Record<string, unknown> = { ...DEF };
let S = {} as Settings;
let state: State = "peeking", out = false, tabOpen = false, busy = false;
let hideT = 0, typeT = 0, lastActive = Date.now(), askId = 0;

/* ---------- drawing and effects ---------- */
const fx = particles($("fx") as HTMLCanvasElement, (low) => {
  const r = fig.getBoundingClientRect(), orb = look.body === "orb";
  return { x: r.left + r.width / 2, y: r.top + r.height * (low ? 0.88 : orb ? 0.47 : 0.37), R: r.width * (orb ? 0.28 : 0.2) };
});
const FX: Partial<Record<State, () => void>> = {
  excited: () => { play("chime"); fx.emit("ring", 1, { r: 150 }); fx.emit("confetti", 50); fx.emit("sparkle", 10, { delay: 0.08 }); },
  happy: () => { play("kiss"); fx.emit("heart", 6, { stagger: 0.08 }); },
  talking: () => play("pop"),
  thinking: () => play("blip"),
  listening: () => { play("blip"); fx.emit("ring", 2, { r: 110, stagger: 0.28, life: 0.9 }); },
  teaching: () => { play("sparkle"); fx.emit("sparkle", 8); },
  sleepy: () => play("yawn"),
};

const setState = (st: State, withFx = true) => {
  state = st;
  fig.innerHTML = figSvg(look, st);
  fx.clear("z");
  if (!reduce) fig.animate([{ scale: ".9" }, { scale: "1.06" }, { scale: "1" }], { duration: 420, easing: "cubic-bezier(.3,1.4,.5,1)" });
  if (withFx) setTimeout(() => FX[st]?.(), out ? 80 : 0);
};

/* ---------- click-through: tell Rust which parts of the window catch the mouse ---------- */
const hits = () => {
  const list: [number, number, number, number][] = [];
  const f = fig.getBoundingClientRect();
  list.push([f.left + f.width * 0.12, f.top + f.height * 0.1, f.width * 0.76, f.height * 0.8]);
  if (!bubble.hidden) { const b = bubble.getBoundingClientRect(); list.push([b.left, b.top, b.width, b.height]); }
  void call("set_hit_rects", { list });
};
const hitsSoon = () => { hits(); setTimeout(hits, 260); setTimeout(hits, 560); };

const setOut = (v: boolean) => { out = v; fig.classList.toggle("out", v); hitsSoon(); };
const rest = () => {
  if (tabOpen || busy) return;
  setOut(false);
  setState("peeking", false);
};

/* ---------- speech ---------- */
const speak = (t: string) => {
  if (S.voice) void voiceSpeak(t, S);
  else if (S.babble) babble(t);
};
const say = (text: string, o: { cloud?: boolean; stay?: boolean; actions?: Action[]; typed?: boolean; voice?: boolean } = {}) => {
  clearInterval(typeT); clearTimeout(hideT);
  $("who").textContent = String(look.name || "Pip");
  const b = $("brain"); b.textContent = o.cloud ? "cloud AI, this answer only" : "on this computer"; b.classList.toggle("cloud", !!o.cloud);
  acts.innerHTML = ""; acts.hidden = !o.actions?.length;
  o.actions?.forEach((a) => { const el = document.createElement("button"); el.className = "btn ghost"; el.textContent = a.label; el.onclick = () => { a.run(); }; acts.append(el); });
  const wasHidden = bubble.hidden;
  bubble.hidden = false; btxt.textContent = text;
  if (!reduce && wasHidden) bubble.animate([{ opacity: 0, transform: "translateY(8px) scale(.94)" }, { opacity: 1, transform: "none" }], { duration: 240, easing: "cubic-bezier(.3,1.3,.5,1)" });
  if (!reduce && o.typed !== false) { let i = 0; btxt.textContent = ""; typeT = window.setInterval(() => { btxt.textContent = text.slice(0, ++i); if (i >= text.length) { clearInterval(typeT); hits(); } }, 16); }
  if (o.voice !== false) speak(text);
  hitsSoon();
  if (!o.stay) hideT = window.setTimeout(hush, Math.min(20000, Math.max(4500, text.length * 60)));
};
const hush = () => { clearInterval(typeT); clearTimeout(hideT); bubble.hidden = true; hits(); rest(); };

/* ---------- data ---------- */
const loadAll = async () => {
  S = await settings();
  look = { ...DEF, ...((await get<Record<string, unknown>>("look")) || {}) };
  setSound(S.sound);
  fig.innerHTML = figSvg(look, state);
  fig.setAttribute("aria-label", `Open ${look.name || "Pip"}'s tab`);
};
const addRem = async (r: Rem) => { const rems = (await get<Rem[]>("rems")) || []; rems.unshift(r); await put("rems", rems); };
const addNote = async (t: string) => { const notes = (await get<Note[]>("notes")) || []; notes.unshift({ id: newId(), t, at: Date.now() }); await put("notes", notes); };

/* ---------- the router ---------- */
const BRAIN_OFF = "My on-device brain isn't running yet. Install Ollama (on a Chromebook, in the Linux terminal), then run \"ollama pull moondream\". Or tick \"Use cloud AI\" in the ask bar.";
const NEED_BRAIN = inExt
  ? "I need a brain to answer that. Want me to help set one up? It takes one paste in a terminal."
  : "I need a brain to answer that. Want me to set one up? I'll ask before downloading anything.";
const ORIGIN_BLOCKED = "Ollama is running but won't talk to Chrome yet. Set OLLAMA_ORIGINS=chrome-extension://* for Ollama and restart it (the README has the exact steps).";

const think = async (msg: AskMsg) => {
  const id = ++askId;
  busy = true; lastActive = Date.now();
  setOut(true); setState("thinking"); say("Hmm, one sec...", { cloud: msg.cloud, stay: true, voice: false });
  try {
    const hasMedia = !!(msg.shots?.length || msg.files?.length);
    const intent = hasMedia ? { kind: "ai" as const, needsScreen: false } : understand(msg.q);
    switch (intent.kind) {
      case "timer":
        await addRem({ id: newId(), t: intent.label, due: Date.now() + intent.ms, kind: "timer", done: false });
        setState("excited");
        return say(`Timer set for ${fmtDuration(intent.ms)}. I'll cheer when it's done!`);
      case "reminder":
        await addRem({ id: newId(), t: intent.text, due: intent.due, kind: "rem", done: false });
        setState("happy");
        return say(`Got it. I'll remind you: "${intent.text}", ${fmtWhen(intent.due)}.`);
      case "alarm":
        await addRem({ id: newId(), t: "Alarm", due: intent.due, kind: "alarm", done: false });
        setState("happy");
        return say(`Alarm set for ${fmtWhen(intent.due)}. Keep me running so I can ring!`);
      case "note":
        await addNote(intent.text);
        setState("happy");
        return say("Saved to your notes.");
      case "trash":
        if (inExt) { setState("thinking"); return say("I can't touch your files from Chrome. Pip's desktop app can do that one."); }
        return await trash(intent.name);
    }
    let shots = msg.shots ?? [];
    if (msg.files?.length) shots = shots.concat(await call<number[]>("shots_from_saved", { files: msg.files }));
    if (intent.needsScreen && !shots.length) {
      if (S.scope === "snip") {
        busy = false; setState("listening");
        say("I can only see what you snip right now. Drag a box over it and I'll take a look.", { stay: true });
        setTimeout(() => call("show_snip", { q: msg.q }), 900);
        return;
      }
      try { shots = [(await call<Shot>("capture_for_question")).id]; }
      catch (e) { setState("idle"); return say(String(e)); }
      say("Let me look...", { cloud: msg.cloud, stay: true, voice: false });
    }
    let text: string;
    if (msg.cloud) {
      text = await call<string>("ask_cloud", { q: msg.q, shots });
    } else {
      let streamed = "", started = false;
      const stop = await on<{ id: number; text: string }>("pip:token", (t) => {
        if (t.id !== id) return;
        if (!started) { started = true; setState("talking", true); }
        streamed += t.text;
        say(streamed, { stay: true, typed: false, voice: false });
      });
      try { text = await call<string>("ask_local", { id, q: msg.q, shots }); } finally { stop(); }
    }
    if (id !== askId) return;
    setState(msg.forCompare ? "teaching" : "talking", !msg.cloud ? false : true);
    say(text.trim(), { cloud: msg.cloud, typed: !!msg.cloud });
    if (msg.forCompare) void send("pip:answer", { for: "compare", text: text.trim(), cloud: msg.cloud });
  } catch (e) {
    const err = String(e);
    if (msg.forCompare) void send("pip:answer", { for: "compare", text: "I couldn't compare them this time. Check my bubble for why.", cloud: msg.cloud });
    setState("sleepy", false);
    if (!inExt && (err === "ollama-off" || err === "no-model")) say(NEED_BRAIN, { stay: true, actions: [{ label: "Set up my brain", run: () => { hush(); void call("open_tab", { section: "privacy" }); } }, { label: "Not now", run: hush }] });
    else if (err === "ollama-off") say(BRAIN_OFF, { stay: true, actions: [{ label: "Got it", run: hush }] });
    else if (err === "no-model") say("Ollama is running, but I need a model that can see pictures. Run \"ollama pull qwen2.5vl\" and ask me again.", { stay: true, actions: [{ label: "Got it", run: hush }] });
    else if (err === "no-brain") say(NEED_BRAIN, { stay: true, actions: [{ label: "Set up my brain", run: () => { hush(); void call("open_tab", { section: "privacy" }); } }, { label: "Not now", run: hush }] });
    else if (err === "nano-downloadable") offerDownload(msg);
    else if (err === "nano-no-images") say("Chrome's built-in brain can't look at pictures on this device. Tick \"Cloud\" for this one, or set up Ollama in Privacy.", { stay: true, actions: [{ label: "Got it", run: hush }] });
    else if (err === "ollama-origin") say(ORIGIN_BLOCKED, { stay: true, actions: [{ label: "Got it", run: hush }] });
    else if (err === "no-key") say(`To use cloud AI, add your Anthropic API key in Privacy. It stays in ${KEY_HOME}.`, { stay: true, actions: [{ label: "Open Privacy", run: () => { hush(); void call("open_tab", { section: "privacy" }); } }] });
    else { setState("idle"); say(err); }
  } finally {
    if (id === askId) busy = false;
  }
};

/* ---------- Chrome's built-in AI: ask before the one-time download ---------- */
const offerDownload = (msg: AskMsg) => {
  setState("listening");
  say("Chrome can give me a brain that lives right on this device. It's a one-time download, and nothing you ask ever leaves your computer. Can I download it?", {
    stay: true,
    actions: [
      { label: "Yes, download it", run: () => void downloadBrain(msg) },
      { label: "Not now", run: hush },
    ],
  });
};
const downloadBrain = async (msg: AskMsg) => {
  busy = true; setState("thinking");
  say("Downloading my brain... 0%", { stay: true, voice: false, typed: false });
  const stop = await on<number>("pip:brain-progress", (f) => say(`Downloading my brain... ${Math.round(f * 100)}%`, { stay: true, voice: false, typed: false }));
  try {
    await call("brain_download");
    busy = false; setState("excited");
    say("Brain downloaded! Let me answer that now.", { voice: false });
    setTimeout(() => void think({ ...msg, shots: [] }), 1200);
  } catch (e) {
    busy = false; setState("sleepy", false);
    say(`The download didn't work: ${e}. Make sure you have about 22 GB free, then try again.`, { stay: true, actions: [{ label: "Okay", run: hush }] });
  } finally { stop(); }
};

const trash = async (name: string) => {
  const found = await call<{ path: string; name: string; folder: string }[]>("find_files", { name });
  if (!found.length) { setState("thinking"); return say(`I couldn't find "${name}" in your Desktop, Downloads or Documents.`); }
  const f = found[0];
  say(`I found ${f.name} in ${f.folder}. Check the box I just opened.`, { stay: true });
  const ok = await call<boolean>("trash_file", { path: f.path }).catch((e) => { say(String(e)); return null; });
  if (ok === null) return;
  if (!ok) { setState("idle"); return say("Okay, I left it alone."); }
  setState("happy");
  say(`Done. ${f.name} is in the Trash if you change your mind.`, {
    actions: [{ label: "Undo", run: async () => { try { await call("untrash_file", { path: f.path }); say("Restored it!"); } catch (e) { say(String(e)); } } }],
  });
};

/* ---------- reminders and timers ---------- */
const notify = async (title: string, body: string) => {
  if (!inTauri) return;
  const n = await import("@tauri-apps/plugin-notification");
  let ok = await n.isPermissionGranted();
  if (!ok) ok = (await n.requestPermission()) === "granted";
  if (ok) n.sendNotification({ title, body });
};
const ding = (line: string) => {
  lastActive = Date.now();
  setOut(true); setState("excited"); say(line, { stay: true, actions: [{ label: "Thanks!", run: hush }] });
};
const tick = async () => {
  if (inExt) {
    // in Chrome, only the Pip in the tab you're looking at rings; the service worker covers the rest
    if (document.visibilityState === "visible") { const [line] = await call<string[]>("fire_due"); if (line) ding(line); }
  } else {
    const rems = (await get<Rem[]>("rems")) || [];
    const due = rems.filter((r) => !r.done && !r.fired && r.due <= Date.now());
    if (due.length) {
      const left = rems.filter((r) => !(r.kind === "timer" && due.includes(r))).map((r) => (due.includes(r) ? { ...r, fired: true } : r));
      await put("rems", left);
      const r = due[0];
      const line = r.kind === "timer" ? `Ding! Your ${r.t} is done.` : r.kind === "alarm" ? "Wakey wakey! Your alarm is ringing." : `Reminder: ${r.t}`;
      ding(line);
      void notify(String(look.name || "Pip"), line);
    }
  }
  if (state === "peeking" && !busy && Date.now() - lastActive > 10 * 60000) { setState("sleepy"); sleepZ(); }
};
let zT = 0;
const sleepZ = () => { clearInterval(zT); zT = window.setInterval(() => (state === "sleepy" && !out ? fx.emit("z", 1) : clearInterval(zT)), 1400); };

/* ---------- input ---------- */
let down: { x: number; y: number } | null = null, dragged = false, extDrag = false;
fig.addEventListener("pointerdown", (e) => { down = { x: e.screenX, y: e.screenY }; dragged = false; if (inExt) fig.setPointerCapture(e.pointerId); });
fig.addEventListener("pointermove", async (e) => {
  if (extDrag && down) {
    // in Chrome, Pip's frame moves on the page; screen coordinates stay steady while it does
    void call("move_pip", { dx: e.screenX - down.x, dy: e.screenY - down.y });
    down = { x: e.screenX, y: e.screenY };
    return;
  }
  if (!down || dragged || Math.hypot(e.screenX - down.x, e.screenY - down.y) < 6) return;
  dragged = true;
  if (inExt) { extDrag = true; return; }
  down = null;
  if (inTauri) { const { getCurrentWindow } = await import("@tauri-apps/api/window"); void getCurrentWindow().startDragging(); }
});
addEventListener("pointerup", () => { down = null; if (extDrag) { extDrag = false; hitsSoon(); } });
if (inExt) {
  // hand clicks back to the page as soon as the pointer leaves Pip and the bubble
  let relT = 0;
  addEventListener("pointermove", (e) => {
    if (e.buttons || extDrag || (e.target as Element).closest?.("#fig,#bubble")) return;
    if (Date.now() - relT > 150) { relT = Date.now(); void call("release_pointer"); }
  });
}
fig.addEventListener("click", () => {
  if (dragged) return;
  lastActive = Date.now();
  play("squish");
  void call("toggle_tab");
});
fig.addEventListener("dblclick", () => call("dock_pip"));
fig.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fig.click(); } });

/* ---------- events from Rust and the other windows ---------- */
void on<string>("pip:mode", (m) => {
  lastActive = Date.now();
  if (m === "listening") { setOut(true); setState("listening"); bubble.hidden = true; }
  else rest();
});
void on<boolean>("pip:tab", (open) => {
  tabOpen = open; lastActive = Date.now();
  play("whoosh");
  if (open) { setOut(true); setState("idle", false); } else if (!busy && bubble.hidden) rest();
});
void on<AskMsg>("pip:ask", (m) => void think(m));
void on<{ text: string; state?: State }>("pip:say", (m) => { lastActive = Date.now(); setOut(true); if (m.state) setState(m.state); say(m.text); });
void on<string>("pip:data", (k) => { if (k === "look" || k === "settings" || k === "all") void loadAll(); });
void on<string>("pip:ding", ding);
void on("pip:docked", () => setTimeout(() => fx.emit("dust", 6), 300));
void on("pip:onboarded", async () => { await loadAll(); setOut(true); setState("excited"); say("All set! I'll wait by the edge. Click me anytime."); });
void on("pip:no-hotkeys", () => say("Hotkeys don't work on this desktop, so use my tray icon to ask or snip.", { stay: true, actions: [{ label: "Okay", run: hush }] }));
addEventListener("resize", hits);

await loadAll();
setState("peeking", false);
hitsSoon();
setInterval(tick, 1000);
