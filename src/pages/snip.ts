// Alt+S: a see-through overlay on one monitor. Drag a box, then Ask, Save or Cancel.
// Nothing is captured until a button is pressed, and the overlay hides itself first.

import "../styles/base.css";
import { call, on, send, get, put, settings, newId, hideSelf, type Shot, type Snip } from "../lib/api";

const el = document.getElementById("snip")!, hint = document.getElementById("hint")!;
let q = "", rect = { x: 0, y: 0, w: 0, h: 0 }, sx = 0, sy = 0, dragging = false;

const clear = () => el.querySelectorAll(".sel,.bar,.consent").forEach((n) => n.remove());
const reset = () => { clear(); el.classList.remove("drag"); hint.hidden = false; dragging = false; };
const cancel = () => { reset(); void hideSelf("snip"); void send("pip:mode", "rest"); };

el.addEventListener("pointerdown", (e) => {
  if ((e.target as Element).closest(".bar,.consent")) return;
  clear();
  sx = e.clientX; sy = e.clientY; dragging = true;
  el.classList.add("drag"); hint.hidden = true;
  const s = document.createElement("div"); s.className = "sel"; el.append(s);
  rect = { x: sx, y: sy, w: 0, h: 0 };
  el.setPointerCapture(e.pointerId);
});
el.addEventListener("pointermove", (e) => {
  if (!dragging) return;
  rect = { x: Math.min(sx, e.clientX), y: Math.min(sy, e.clientY), w: Math.abs(e.clientX - sx), h: Math.abs(e.clientY - sy) };
  Object.assign(el.querySelector<HTMLElement>(".sel")!.style, { left: rect.x + "px", top: rect.y + "px", width: rect.w + "px", height: rect.h + "px" });
});
el.addEventListener("pointerup", () => {
  if (!dragging) return;
  dragging = false;
  if (rect.w < 12 || rect.h < 12) return reset();
  const bar = document.createElement("div");
  bar.className = "bar";
  bar.innerHTML = `<input type="text" id="sq" placeholder="Ask about this (optional)" aria-label="Question about this snip"><label><input type="checkbox" id="sc"> Cloud</label><button class="btn" data-s="ask">Ask Pip</button><button class="btn ghost" data-s="save">Save to tab</button><button class="btn ghost" data-s="cancel">Cancel</button>`;
  el.append(bar);
  const below = rect.y + rect.h + 60 < innerHeight;
  bar.style.left = Math.max(8, Math.min(rect.x, innerWidth - bar.offsetWidth - 8)) + "px";
  bar.style.top = (below ? rect.y + rect.h + 8 : Math.max(8, rect.y - 56)) + "px";
  const sq = bar.querySelector<HTMLInputElement>("#sq")!;
  sq.value = q;
  sq.focus();
  sq.addEventListener("keydown", (e) => { if (e.key === "Enter") act("ask"); });
});

const act = async (a: string, consented = false) => {
  if (a === "cancel") { cancel(); return send("pip:say", { text: "Okay, I didn't keep anything." }); }
  const question = (document.getElementById("sq") as HTMLInputElement)?.value.trim() || "What do you think of this?";
  const cloud = a === "ask" && (document.getElementById("sc") as HTMLInputElement)?.checked;
  if (cloud && !consented && (await settings()).askCloud) return showConsent();
  const r = { ...rect };
  reset();
  let shot: Shot;
  try { shot = await call<Shot>("snip_capture", r); }
  catch (e) { void hideSelf("snip"); return send("pip:say", { text: String(e), state: "thinking" }); }
  if (a === "save") {
    const file = await call<string>("save_shot", { id: shot.id });
    const snips = (await get<Snip[]>("snips")) || [];
    const label = q || `Snip ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
    snips.unshift({ id: newId(), file, label: label.slice(0, 40), at: Date.now() });
    await put("snips", snips);
    return send("pip:say", { text: "Saved to your Snips.", state: "happy" });
  }
  void send("pip:ask", { q: question, cloud, shots: [shot.id] });
};

const showConsent = () => {
  el.querySelector(".consent")?.remove();
  const c = document.createElement("div");
  c.className = "consent";
  c.innerHTML = `<b>Send this snip to cloud AI?</b><span>Only this picture and your question go to Claude. Nothing is saved.</span><div class="row"><button class="btn ghost" data-c="no">Keep it local</button><button class="btn" data-c="yes">Send it</button></div>`;
  el.append(c);
  const bar = el.querySelector<HTMLElement>(".bar")!;
  c.style.left = bar.style.left;
  c.style.top = Math.max(8, parseFloat(bar.style.top) - c.offsetHeight - 8) + "px";
};

el.addEventListener("click", (e) => {
  const t = e.target as Element;
  const b = t.closest<HTMLElement>("[data-s]");
  if (b) return void act(b.dataset.s!);
  const c = t.closest<HTMLElement>("[data-c]");
  if (c) {
    if (c.dataset.c === "no") (document.getElementById("sc") as HTMLInputElement).checked = false;
    void act("ask", c.dataset.c === "yes");
  }
});
addEventListener("keydown", (e) => { if (e.key === "Escape") cancel(); });
void on<string>("pip:snip-open", (question) => { q = question || ""; reset(); });
