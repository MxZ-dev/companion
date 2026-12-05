// The Alt+B ask bar. It only collects the question (and cloud consent) and hands it to Pip.

import "../styles/base.css";
import { understand } from "../lib/brain";
import { on, send, settings, esc, hideSelf } from "../lib/api";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const q = $<HTMLInputElement>("q"), cloud = $<HTMLInputElement>("cloud"), consent = $("consent");
const SUGS = ["Recite the poem on my screen", "Explain this", "Set a 10 minute timer", "Remind me to drink water at 3pm", "Note: buy a birthday card", "Put old-draft.docx in the trash", "How should I reply to my friend?", "What do you think of this song?"];
$("sugs").innerHTML = SUGS.map((s) => `<button type="button">${esc(s)}</button>`).join("");

let pending = "";
const close = (rest = true) => { consent.hidden = true; pending = ""; void hideSelf("ask"); if (rest) void send("pip:mode", "rest"); };
const mode = () => {
  $("mode").textContent = cloud.checked
    ? "Only this question goes to cloud AI, plus a screenshot if it's about your screen."
    : "Answered on this computer. Nothing leaves it.";
};
cloud.addEventListener("change", mode);

const go = (text: string, useCloud: boolean) => {
  close(false);
  void send("pip:ask", { q: text, cloud: useCloud });
};

const submit = async (text: string) => {
  text = text.trim();
  if (!text) return;
  const S = await settings();
  const i = understand(text);
  // local intents never need the cloud
  if (!cloud.checked || i.kind !== "ai" || !S.askCloud) return go(text, cloud.checked && i.kind === "ai");
  pending = text;
  const screen = i.needsScreen;
  $("cTitle").textContent = screen ? "Send this question and a screenshot to cloud AI?" : "Send this question to cloud AI?";
  $("cBody").textContent = screen
    ? `Your question and a picture of ${S.scope === "screen" ? "your screen" : S.scope === "window" ? "the window you were using" : "the box you snip"} go to Claude. Nothing is saved.`
    : "Only the words of your question are sent. The answer is not saved anywhere.";
  consent.hidden = false;
  $("cYes").focus();
};

$("f").addEventListener("submit", (e) => { e.preventDefault(); void submit(q.value); });
$("sugs").addEventListener("click", (e) => { const b = (e.target as Element).closest("button"); if (b) void submit(b.textContent || ""); });
$("cYes").onclick = () => go(pending, true);
$("cNo").onclick = () => go(pending, false);
addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });

void on("pip:ask-open", () => {
  q.value = ""; cloud.checked = false; consent.hidden = true; mode();
  setTimeout(() => q.focus(), 30);
  document.getElementById("ask")!.animate([{ opacity: 0, transform: "translateY(-10px) scale(.97)" }, { opacity: 1, transform: "none" }], { duration: 220, easing: "ease-out" });
});
q.focus();
