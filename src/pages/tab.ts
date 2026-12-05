// Pip's edge tab: notes, reminders and timers, saved snips, compare, look and privacy.

import "../styles/base.css";
import { DEF, figSvg, PRESETS, ORBC, OACCS, FACES, BODIES, HAIRS, HAIRC, HOODC, SKINS, EYES, ACCS } from "../character/draw.js";
import { play, setSound } from "../fx/sound";
import { PRESETS as VOICES, voices, speak, pickVoice } from "../fx/voice";
import { mountBrain } from "../ui/brainSetup";
import { fmtDuration, fmtWhen, whenIn } from "../lib/brain";
import { call, on, send, get, put, settings, saveSettings, newId, esc, SCOPES, KEY_HOME, inExt, type Note, type Rem, type Snip, type Settings } from "../lib/api";

type Section = "notes" | "rems" | "snips" | "compare" | "look" | "privacy";
const TABS: [Section, string][] = [["notes", "Notes"], ["rems", "Reminders"], ["snips", "Snips"], ["compare", "Compare"], ["look", "Look"], ["privacy", "Privacy"]];
const $ = (id: string) => document.getElementById(id)!;
const body = $("tbody");

let section: Section = "notes";
let notes: Note[] = [], rems: Rem[] = [], snips: Snip[] = [], S: Settings, look: Record<string, any> = { ...DEF };
let picked: number[] = [], verdict: { text: string; cloud: boolean } | null = null, comparing = false;
let stopBrain = () => {};
let confirmForget = false, confirmCloud = false, keyMsg = "", keySaved = false, brain: { running: boolean; models: string[]; blocked?: boolean } = { running: false, models: [] };
const thumbs = new Map<string, string>();

const load = async () => {
  [notes, rems, snips] = await Promise.all([get<Note[]>("notes"), get<Rem[]>("rems"), get<Snip[]>("snips")]).then((r) => r.map((x) => x || []) as [Note[], Rem[], Snip[]]);
  S = await settings();
  look = { ...DEF, ...((await get<Record<string, unknown>>("look")) || {}) };
  setSound(S.sound);
  picked = picked.filter((id) => snips.some((s) => s.id === id));
};

/* ---------- header and section tabs ---------- */
const renderTabs = () => {
  const n: Partial<Record<Section, number>> = { notes: notes.length, rems: rems.filter((r) => !r.done && !r.fired).length, snips: snips.length };
  $("tabs").innerHTML = TABS.map(([k, l]) => `<button role="tab" data-t="${k}" aria-selected="${k === section}">${l}${n[k] ? `<span class="n">${n[k]}</span>` : ""}</button>`).join("");
  $("thOrb").innerHTML = figSvg(look, "idle");
  $("thName").textContent = look.name || "Pip";
};

const thumbOf = async (file: string) => {
  if (!thumbs.has(file)) thumbs.set(file, await call<string>("saved_snip_url", { file }).catch(() => ""));
  return thumbs.get(file)!;
};
const check = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const chips = (list: [string, string][], key: string) => `<div class="chips">${list.map(([v, l]) => `<button class="chip" data-look="${key}" data-v="${v}" aria-pressed="${look[key] === v}">${esc(l)}</button>`).join("")}</div>`;
const swatches = (list: string[], key: string) => `<div class="swatches">${list.map((c) => `<button class="swc" data-look="${key}" data-v="${c}" style="background:${c}" aria-label="Colour ${c}" aria-pressed="${look[key] === c}"></button>`).join("")}</div>`;
const stog = (key: string, on: boolean, label: string) => `<div class="sw">${label}<button class="tog" role="switch" data-stog="${key}" aria-checked="${on}" aria-label="${label}"></button></div>`;
const tog = (key: string, on: boolean, label: string) => `<div class="sw">${label}<button class="tog" role="switch" data-tog="${key}" aria-checked="${on}" aria-label="${label}"></button></div>`;

/* ---------- section bodies ---------- */
const render = async () => {
  renderTabs();
  stopBrain(); stopBrain = () => {};
  if (section === "notes") {
    body.innerHTML = `<form class="add" data-f="note"><input name="t" placeholder="Write a note..." aria-label="New note"><button class="btn">Add</button></form>` +
      (notes.length ? notes.map((n) => `<div class="item"><div class="t">${esc(n.t)}<small>${fmtWhen(n.at)}</small></div><button class="del" data-del="note" data-id="${n.id}" aria-label="Delete note">&#x2715;</button></div>`).join("")
        : `<p class="lbl">No notes yet. Press Alt + B and say "note: call the dentist", or type one above.</p>`);
  }
  if (section === "rems") {
    const timers = rems.filter((r) => r.kind === "timer");
    const others = rems.filter((r) => r.kind !== "timer");
    body.innerHTML = `<div class="lbl">Timers</div>` +
      (timers.length ? timers.map((t) => `<div class="item"><div class="t"><span class="timer" data-timer="${t.id}">${fmtDuration(t.due - Date.now())}</span><small>${esc(t.t)}</small></div><button class="del" data-del="rem" data-id="${t.id}" aria-label="Cancel timer">&#x2715;</button></div>`).join("") : `<p class="lbl" style="margin:0">No timers running. Try "set a 10 minute timer".</p>`) +
      `<div class="lbl">Reminders and alarms</div><form class="add" data-f="rem"><input name="t" placeholder="Remind me to..." aria-label="Reminder text"><select name="w" aria-label="When"><option value="in 10 minutes">In 10 min</option><option value="in 1 hour">In 1 hour</option><option value="tonight">Tonight 8 PM</option><option value="tomorrow 9am">Tomorrow 9 AM</option></select><button class="btn">Add</button></form>` +
      others.map((r) => `<div class="item ${r.done ? "done" : ""}"><input type="checkbox" data-chk="${r.id}" ${r.done ? "checked" : ""} aria-label="Done"><div class="t">${esc(r.t)}<small>${r.kind === "alarm" ? "Alarm" : "Reminder"} · ${fmtWhen(r.due)}${r.fired && !r.done ? " · rang" : ""}</small></div><button class="del" data-del="rem" data-id="${r.id}" aria-label="Delete">&#x2715;</button></div>`).join("");
  }
  if (section === "snips") {
    body.innerHTML = `<div class="add"><button class="btn" data-act="snip" style="flex:1">New snip</button><button class="btn ghost" data-act="compare" style="flex:1">Compare picked (${picked.length}/2)</button></div><p class="lbl" style="margin:0">Tap two snips to pick them for Compare. Unsaved snips are never kept.</p>` +
      (snips.length ? `<div class="snips">${snips.map((s) => `<button class="snip" data-pick="${s.id}" aria-pressed="${picked.includes(s.id)}"><img data-file="${esc(s.file)}" alt=""><span class="row"><small>${esc(s.label)}</small><span class="del" data-del="snip" data-id="${s.id}" role="button" aria-label="Delete snip">&#x2715;</span></span></button>`).join("")}</div>` : `<p class="lbl">No saved snips. Press Alt + S, drag a box, then "Save to tab".</p>`);
    for (const img of body.querySelectorAll<HTMLImageElement>("img[data-file]")) img.src = await thumbOf(img.dataset.file!);
  }
  if (section === "compare") {
    const A = snips.find((s) => s.id === picked[0]), B = snips.find((s) => s.id === picked[1]);
    if (!A || !B) { body.innerHTML = `<p class="lbl">Pick two snips in the Snips tab and Pip will compare them: two products, two drafts, two designs.</p><button class="btn" data-act="toSnips">Go to Snips</button>`; return; }
    body.innerHTML = `<div class="cmp">${[A, B].map((s) => `<div><img data-file="${esc(s.file)}" alt=""><small class="lbl">${esc(s.label)}</small></div>`).join("")}</div>
      <label class="sw" style="font-size:13px"><span>Use cloud AI for this one</span><input type="checkbox" id="cmpCloud" ${confirmCloud ? "checked" : ""}></label>` +
      (confirmCloud ? `<div class="confirm"><b>Send these two snips to cloud AI?</b>Only these two pictures and the question go. The answer is not saved anywhere.<div class="add"><button class="btn ghost" data-act="cloudNo" style="flex:1">Keep it local</button><button class="btn" data-act="cloudYes" style="flex:1">Send them</button></div></div>`
        : `<button class="btn" data-act="runCompare" ${comparing ? "disabled" : ""}>${comparing ? "Pip is comparing..." : "Ask Pip to compare"}</button>`) +
      (verdict ? `<div class="verdict"><b>Pip says${verdict.cloud ? " (cloud AI)" : ""}:</b> ${esc(verdict.text)}</div>` : "");
    for (const img of body.querySelectorAll<HTMLImageElement>("img[data-file]")) img.src = await thumbOf(img.dataset.file!);
  }
  if (section === "look") {
    const orb = look.body === "orb";
    body.innerHTML = `<div class="preview">${figSvg(look, "happy")}</div>
      <div class="lbl">Name</div><input id="nm" value="${esc(look.name)}" maxlength="16" aria-label="Name">
      <div class="lbl">Presets</div><div class="chips">${PRESETS.map(([n], i) => `<button class="chip" data-preset="${i}">${esc(n)}</button>`).join("")}</div>
      <div class="lbl">Body</div>${chips(BODIES, "body")}` +
      (orb ? `<div class="lbl">Colour</div>${swatches(ORBC, "orb")}<div class="lbl">Face</div>${chips(FACES, "face")}<div class="lbl">Eyes</div>${chips(EYES, "eyes")}<div class="lbl">Accessory</div>${chips(OACCS, "oacc")}${tog("hands", !!look.hands, "Floating hands")}${tog("glow", !!look.glow, "Soft glow")}`
        : `<div class="lbl">Hair</div>${chips(HAIRS, "hair")}${swatches(HAIRC, "hairC")}<div class="lbl">Hoodie</div>${swatches(HOODC, "hood")}<div class="lbl">Skin</div>${swatches(SKINS, "skin")}<div class="lbl">Eyes</div>${chips(EYES, "eyes")}<div class="lbl">Accessory</div>${chips(ACCS, "acc")}`) +
      tog("cheeks", !!look.cheeks, "Blush") + `<button class="btn ghost" data-act="resetLook">Back to plain black and white</button>` +
      `<div class="lbl">Voice</div>${stog("voice", S.voice, "Read replies out loud")}${stog("babble", S.babble, "Cute babble in text bubbles")}
      <div class="chips">${VOICES.map((p) => `<button class="chip" data-vpreset="${p.id}" aria-pressed="${Math.abs(S.voicePitch - p.pitch) < 0.01 && Math.abs(S.voiceRate - p.rate) < 0.01}">${p.label}</button>`).join("")}</div>
      <select id="voiceName" aria-label="Voice"><option value="">Automatic (a nice one on this device)</option></select>
      <label class="sw">Pitch<input type="range" id="vp" min="0.5" max="2" step="0.05" value="${S.voicePitch}" aria-label="Pitch"></label>
      <label class="sw">Speed<input type="range" id="vr" min="0.7" max="1.4" step="0.02" value="${S.voiceRate}" aria-label="Speed"></label>
      <button class="btn" data-act="tryVoice">Try it</button>`;
    const sel = body.querySelector<HTMLSelectElement>("#voiceName")!, list = await voices(), auto = pickVoice(list);
    sel.insertAdjacentHTML("beforeend", list.filter((v) => /^en/i.test(v.lang)).concat(list.filter((v) => !/^en/i.test(v.lang)))
      .map((v) => `<option value="${esc(v.name)}" ${S.voiceName === v.name ? "selected" : ""}>${esc(v.name)}${v.localService ? "" : " (online: Google hears the words)"}${!S.voiceName && auto === v ? " *" : ""}</option>`).join(""));
  }
  if (section === "privacy") {
    keySaved = await call<boolean>("has_api_key");
    brain = await call<typeof brain>("ollama_status");
    body.innerHTML = `<div class="lbl">What Pip can see</div>` +
      SCOPES.map(([k, t, d]) => `<button class="opt" role="radio" data-scope="${k}" aria-checked="${S.scope === k}"><span class="dot"></span><span><b>${t}</b><small>${d}</small></span></button>`).join("") +
      `<div class="lbl">Voice and sound</div>${tog("voice", S.voice, "Read replies out loud")}${tog("sound", S.sound, "Little sound effects")}<p class="lbl" style="margin:0">Pick Pip's voice under Look.</p>
      <div class="lbl">Pip's brain (on this device)</div><div class="brain" id="brainBox"></div>` +
      (brain.models.length ? `<select id="model" aria-label="Model"><option value="">Pick automatically</option>${brain.models.map((m) => `<option ${S.model === m ? "selected" : ""}>${esc(m)}</option>`).join("")}</select>` : "") +
      `<div class="lbl">Cloud AI (optional)</div>${tog("askCloud", S.askCloud, "Ask me before every cloud question")}
      <div class="add"><input type="password" id="key" placeholder="${keySaved ? (inExt ? "Key saved in this browser" : "Key saved in your keychain") : "Anthropic API key"}" aria-label="Anthropic API key" autocomplete="off"><button class="btn" data-act="saveKey">Save</button>${keySaved ? `<button class="btn ghost" data-act="removeKey">Remove</button>` : ""}</div>
      ${keyMsg ? `<p class="lbl" role="status">${esc(keyMsg)}</p>` : ""}<div class="safe">${check}Pip's brain runs on this computer. Snips are deleted right after Pip looks, unless you press Save. Cloud AI only gets the one question you send it.</div>` +
      "" + (confirmForget ? `<div class="confirm"><b>Forget everything?</b>This deletes all notes, reminders, timers, saved snips and your API key. It can't be undone.<div class="add"><button class="btn ghost" data-act="forgetNo" style="flex:1">Keep it</button><button class="btn danger" data-act="forgetYes" style="flex:1">Forget everything</button></div></div>` : `<button class="btn danger" data-act="forget">Forget everything</button>`);
    stopBrain = mountBrain(body.querySelector<HTMLElement>("#brainBox")!, () => void send("pip:say", { text: "I have a brain now! Ask me anything.", state: "excited" }));
  }
};

/* ---------- actions ---------- */
const tryVoice = () => {
  const line = `Hi! I'm ${look.name || "Pip"}. Do I sound cute?`;
  void speak(line, S);
};
const saveLook = async (patch: Record<string, unknown>) => { look = { ...look, ...patch }; await put("look", look); render(); };
$("tabs").addEventListener("click", (e) => { const b = (e.target as Element).closest<HTMLElement>("[data-t]"); if (b) { section = b.dataset.t as Section; confirmForget = confirmCloud = false; keyMsg = ""; render(); } });
$("tabX").onclick = () => call("close_tab");
addEventListener("keydown", (e) => { if (e.key === "Escape") void call("close_tab"); });

body.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target as HTMLFormElement, t = (f.elements.namedItem("t") as HTMLInputElement).value.trim();
  if (!t) return;
  if (f.dataset.f === "note") { notes.unshift({ id: newId(), t, at: Date.now() }); await put("notes", notes); }
  if (f.dataset.f === "rem") { const w = (f.elements.namedItem("w") as HTMLSelectElement).value; rems.unshift({ id: newId(), t, due: whenIn(w)!, kind: "rem", done: false }); await put("rems", rems); }
  play("pop"); render();
});

body.addEventListener("change", async (e) => {
  const el = e.target as HTMLElement;
  if (el.id === "nm") return saveLook({ name: (el as HTMLInputElement).value.trim() || "Pip" });
  if (el.id === "voiceName") { S = { ...S, voiceName: (el as HTMLSelectElement).value }; await saveSettings({ voiceName: S.voiceName }); return tryVoice(); }
  if (el.id === "vp" || el.id === "vr") { const k = el.id === "vp" ? "voicePitch" : "voiceRate", v = +(el as HTMLInputElement).value; S = { ...S, [k]: v }; await saveSettings({ [k]: v }); return tryVoice(); }
  if (el.id === "model") { S = { ...S, model: (el as HTMLSelectElement).value }; await saveSettings({ model: S.model }); }
  const c = el.closest<HTMLInputElement>("[data-chk]");
  if (c) { const r = rems.find((r) => r.id === +c.dataset.chk!); if (r) { r.done = c.checked; await put("rems", rems); if (r.done) play("correct"); render(); } }
});

body.addEventListener("click", async (e) => {
  const t = e.target as Element;
  const d = t.closest<HTMLElement>("[data-del]");
  if (d) {
    e.stopPropagation();
    const id = +d.dataset.id!, k = d.dataset.del;
    if (k === "note") { notes = notes.filter((n) => n.id !== id); await put("notes", notes); }
    if (k === "rem") { rems = rems.filter((r) => r.id !== id); await put("rems", rems); }
    if (k === "snip") { const s = snips.find((s) => s.id === id); if (s) await call("delete_saved_snip", { file: s.file }); snips = snips.filter((s) => s.id !== id); picked = picked.filter((p) => p !== id); await put("snips", snips); }
    return render();
  }
  const p = t.closest<HTMLElement>("[data-pick]");
  if (p) { const id = +p.dataset.pick!; picked = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id].slice(-2); verdict = null; return render(); }
  const sc = t.closest<HTMLElement>("[data-scope]");
  if (sc) { S = { ...S, scope: sc.dataset.scope as Settings["scope"] }; await saveSettings({ scope: S.scope }); render(); const name = SCOPES.find((s) => s[0] === S.scope)![1].toLowerCase(); return send("pip:say", { text: `Okay. From now on I can see: ${name}.`, state: "happy" }); }
  const st = t.closest<HTMLElement>("[data-stog]");
  if (st) { const k = st.dataset.stog as "voice" | "babble"; S = { ...S, [k]: !S[k] }; await saveSettings({ [k]: S[k] }); return render(); }
  const vp = t.closest<HTMLElement>("[data-vpreset]");
  if (vp) { const p = VOICES.find((p) => p.id === vp.dataset.vpreset)!; S = { ...S, voicePitch: p.pitch, voiceRate: p.rate }; await saveSettings({ voicePitch: p.pitch, voiceRate: p.rate }); await render(); return tryVoice(); }
  const tg = t.closest<HTMLElement>("[data-tog]");
  if (tg) {
    const k = tg.dataset.tog!;
    if (section === "look") return saveLook({ [k]: !look[k] });
    S = { ...S, [k]: !(S as any)[k] }; await saveSettings({ [k]: (S as any)[k] }); setSound(S.sound); return render();
  }
  const lk = t.closest<HTMLElement>("[data-look]");
  if (lk) { play("blip"); return saveLook({ [lk.dataset.look!]: lk.dataset.v }); }
  const pr = t.closest<HTMLElement>("[data-preset]");
  if (pr) { play("sparkle"); return saveLook(PRESETS[+pr.dataset.preset!][1]); }
  const a = t.closest<HTMLElement>("[data-act]")?.dataset.act;
  if (!a) return;
  if (a === "snip") { void call("close_tab"); void call("show_snip", {}); }
  if (a === "toSnips") { section = "snips"; render(); }
  if (a === "compare") {
    if (picked.length < 2) return send("pip:say", { text: "Pick two snips first, then I can compare them." });
    section = "compare"; render();
  }
  if (a === "runCompare" || a === "cloudYes" || a === "cloudNo") {
    const files = picked.map((id) => snips.find((s) => s.id === id)!.file);
    let cloud = a === "cloudYes" || (a === "runCompare" && ((document.getElementById("cmpCloud") as HTMLInputElement)?.checked ?? false));
    if (a === "runCompare" && cloud && S.askCloud) { confirmCloud = true; return render(); }
    if (a === "cloudNo") cloud = false;
    confirmCloud = false; comparing = true; verdict = null; render();
    void send("pip:ask", { q: "Compare these two snips from my screen. Say what's different, then give your pick and why in two or three sentences.", cloud, files, forCompare: true });
  }
  if (a === "tryVoice") return tryVoice();
  if (a === "resetLook") return saveLook({ ...DEF, name: look.name });
  if (a === "saveKey") {
    const k = (document.getElementById("key") as HTMLInputElement).value.trim();
    if (!k) return;
    try { await call("set_api_key", { key: k }); keyMsg = `Saved in ${KEY_HOME}.`; play("correct"); } catch (err) { keyMsg = `Couldn't save the key: ${err}`; }
    render();
  }
  if (a === "removeKey") { await call("remove_api_key"); keyMsg = "Key removed."; render(); }
  if (a === "forget") { confirmForget = true; render(); }
  if (a === "forgetNo") { confirmForget = false; render(); }
  if (a === "forgetYes") {
    confirmForget = false; await call("forget_everything"); thumbs.clear(); picked = []; verdict = null;
    await load(); render(); void send("pip:say", { text: "Done. My memory is a clean slate.", state: "sleepy" });
  }
});

/* ---------- live updates ---------- */
void on<string>("pip:data", async () => { await load(); if (!(section === "look" && document.activeElement?.id === "nm")) render(); });
void on<string | null>("pip:tab-section", async (s) => { await load(); if (s) section = s as Section; confirmForget = false; render(); });
void on<{ for: string; text: string; cloud: boolean }>("pip:answer", (m) => { if (m.for === "compare") { verdict = m; comparing = false; if (section === "compare") render(); } });
setInterval(() => {
  document.querySelectorAll<HTMLElement>("[data-timer]").forEach((el) => { const r = rems.find((r) => r.id === +el.dataset.timer!); if (r) el.textContent = fmtDuration(r.due - Date.now()); });
}, 1000);

await load();
render();
