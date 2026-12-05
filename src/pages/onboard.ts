// First launch: say hi, ask about voice, ask what Pip may see, and promise privacy.
// Pip can't capture anything until this is finished (the scope stays empty in Rust).

import "../styles/base.css";
import { DEF, figSvg } from "../character/draw.js";
import { on, send, settings, saveSettings, get, hideSelf, SCOPES, inExt, type Settings } from "../lib/api";
import { mountBrain, status as brainStatus, ready as brainReady } from "../ui/brainSetup";
import { speak } from "../fx/voice";

const box = document.getElementById("onb")!;
const isMac = !inExt && /Mac/.test(navigator.platform);
let step = 0, look: Record<string, unknown> = { ...DEF };
const draft: { voice: boolean; scope: NonNullable<Settings["scope"]> } = { voice: false, scope: "snip" };
let hasBrain = false, stopBrain = () => {};

const check = '<svg viewBox="0 0 24 24" fill="none" stroke="#2a2530" stroke-width="2.5" stroke-linecap="round"><path d="M5 12l5 5 9-10"/></svg>';
const STEPS = [
  () => `<div class="hero"><span class="orb">${figSvg(look, "happy")}</span><div><h3>Hi, I'm ${look.name || "Pip"}.</h3><p>I float by the edge of your ${inExt ? "web pages" : "screen"}, keep your notes and reminders, and tell you what I think, but only when you want me to.</p></div></div>`,
  () => `<h3>Can I say my opinions out loud?</h3><p>I can read my replies aloud, or keep everything in little text bubbles.</p><div class="two"><button class="opt" role="radio" data-v="1" aria-checked="${draft.voice}"><span class="dot"></span><span><b>Yes, talk to me</b><small>Replies are read aloud</small></span></button><button class="opt" role="radio" data-v="0" aria-checked="${!draft.voice}"><span class="dot"></span><span><b>Text bubbles only</b><small>Quiet mode</small></span></button></div>`,
  () => `<h3>What can I see?</h3><p>You can change this anytime in my tab, under Privacy.</p><div class="opts">${SCOPES.map(([k, t, d]) => `<button class="opt" role="radio" data-sc="${k}" aria-checked="${draft.scope === k}"><span class="dot"></span><span><b>${t}${k === "snip" ? " (recommended)" : ""}</b><small>${d}</small></span></button>`).join("")}</div>` +
    (isMac ? `<p class="note">macOS will ask you to allow Screen Recording for Pip the first time I look. Pip only records a single picture, and only when you ask.</p>` : ""),
  () => `<h3>My brain</h3><p>A brain lets me answer questions and look at snips, right here on this device.</p><div class="brain" id="brainBox"></div><p class="note">You can skip this and do it later from my tab, under Privacy.</p>`,
  () => `<h3>Your stuff stays yours.</h3><ul><li>${check}<span>My brain runs on this device${hasBrain ? " (and it's ready, nice!)" : ". You can set it up anytime in my tab"}.</span></li><li>${check}<span>I ask before sending anything to cloud AI, and only that one question goes.</span></li><li>${check}<span>Snips are deleted right after I look, unless you save them.</span></li><li>${check}<span>Press <kbd>Alt</kbd> + <kbd>B</kbd> to ask me anything, <kbd>Alt</kbd> + <kbd>S</kbd> to snip.</span></li></ul>`,
];

const draw = () => {
  box.innerHTML = `${STEPS[step]()}<div class="steps">${STEPS.map((_, i) => `<i class="${i === step ? "on" : ""}"></i>`).join("")}<span class="sp"></span>${step ? '<button class="btn ghost" data-o="back">Back</button>' : ""}<button class="btn" data-o="next">${step === STEPS.length - 1 ? "Let's go" : step ? "Next" : "Let's set up"}</button></div>`;
  box.querySelector<HTMLElement>('[data-o="next"]')?.focus();
  stopBrain();
  const bb = box.querySelector<HTMLElement>("#brainBox");
  if (bb) stopBrain = mountBrain(bb, () => { hasBrain = true; });
};

box.addEventListener("click", async (e) => {
  const t = e.target as Element;
  const v = t.closest<HTMLElement>("[data-v]");
  if (v) { draft.voice = v.dataset.v === "1"; if (draft.voice) void speak(`Yay! This is my voice. You can change it later.`, await settings()); return draw(); }
  const sc = t.closest<HTMLElement>("[data-sc]"); if (sc) { draft.scope = sc.dataset.sc as typeof draft.scope; return draw(); }
  const o = t.closest<HTMLElement>("[data-o]"); if (!o) return;
  if (o.dataset.o === "back") { step--; return draw(); }
  if (step < STEPS.length - 1) { step++; return draw(); }
  stopBrain();
  await saveSettings({ voice: draft.voice, scope: draft.scope });
  await send("pip:onboarded");
  await hideSelf("onboard");
});

const open = async () => {
  const S = await settings();
  look = { ...DEF, ...((await get<Record<string, unknown>>("look")) || {}) };
  draft.voice = S.voice; draft.scope = S.scope ?? "snip";
  step = 0; draw();
  hasBrain = brainReady(await brainStatus().catch(() => ({ nano: { state: "unavailable" as const, images: false }, ollama: { running: false, blocked: false, models: [] } })));
};
void on("pip:onboard-open", open);
void open();
