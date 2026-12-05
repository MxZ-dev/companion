// "Pip's brain" card, shared by the setup page and the Privacy section of Pip's tab.
// It shows what's working and, if nothing is, offers the easiest way to get a brain:
// Chrome's built-in AI (one click, asks first), or Ollama with one pasted command.

import { call, on, esc, inExt } from "../lib/api";

export type BrainStatus = {
  nano: { state: "unavailable" | "downloadable" | "downloading" | "available"; images: boolean };
  ollama: { running: boolean; blocked: boolean; models: string[] };
};

/** Everything a Chromebook needs, in one line: install Ollama, let Chrome talk to it, get a small vision model. */
export const SETUP_CMD = String.raw`sudo apt-get install -y zstd curl && curl -fsSL https://ollama.com/install.sh | sh && sudo mkdir -p /etc/systemd/system/ollama.service.d && printf '[Service]\nEnvironment="OLLAMA_ORIGINS=chrome-extension://*"\n' | sudo tee /etc/systemd/system/ollama.service.d/pip.conf >/dev/null && sudo systemctl daemon-reload && sudo systemctl restart ollama && sleep 3 && ollama pull moondream && echo "Pip's brain is ready!"`;
const ORIGIN_CMD = String.raw`sudo mkdir -p /etc/systemd/system/ollama.service.d && printf '[Service]\nEnvironment="OLLAMA_ORIGINS=chrome-extension://*"\n' | sudo tee /etc/systemd/system/ollama.service.d/pip.conf >/dev/null && sudo systemctl daemon-reload && sudo systemctl restart ollama`;

export const status = async (): Promise<BrainStatus> =>
  inExt
    ? call<BrainStatus>("brain_status")
    : { nano: { state: "unavailable", images: false }, ollama: { blocked: false, ...(await call<{ running: boolean; models: string[] }>("ollama_status")) } };

export const ready = (b: BrainStatus) => b.nano.state === "available" || (b.ollama.running && !b.ollama.blocked && b.ollama.models.length > 0);

const ok = (t: string) => `<div class="status"><i class="on"></i>${t}</div>`;
const cmdBox = (cmd: string) =>
  `<div class="cmd"><code>${esc(cmd)}</code><button class="btn" data-brain="copy" data-cmd="${esc(cmd)}">Copy</button></div>`;

/** The card's HTML for the current status. `progress` is 0..1 while Chrome's model downloads. */
export const card = (b: BrainStatus, progress: number | null, copied: boolean) => {
  const parts: string[] = [];
  const nano = b.nano.state, ol = b.ollama;
  if (nano === "available") parts.push(ok(`Chrome's built-in AI is ready${b.nano.images ? "" : " (it can't look at pictures here)"}. Nothing leaves this device.`));
  if (ol.running && !ol.blocked && ol.models.length) parts.push(ok(`Ollama is running with ${ol.models.length} model${ol.models.length > 1 ? "s" : ""}.`));
  if (parts.length) return parts.join("");

  if (progress !== null || nano === "downloading")
    return `<p>Downloading my brain... ${Math.round((progress ?? 0) * 100)}%</p><div class="pbar"><i style="width:${Math.round((progress ?? 0) * 100)}%"></i></div><p class="lbl">Keep Chrome open. It only downloads once.</p>`;
  if (nano === "downloadable")
    return `<p><b>Chrome can give me a brain that lives on this device.</b> It's a one-time download of a few GB. After that, nothing you ask leaves your computer.</p>
      <button class="btn" data-brain="download">Download my brain</button>`;
  if (ol.running && ol.blocked)
    return `<p><b>Ollama is running, but Chrome isn't allowed to talk to it yet.</b> Open the <b>Terminal</b> app, paste this with <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>V</kbd> and press Enter:</p>${cmdBox(ORIGIN_CMD)}${copied ? `<p class="lbl" role="status">Copied! I'll notice by myself once it's done.</p>` : ""}`;
  if (ol.running && !ol.models.length)
    return `<p><b>Ollama is running but has no model yet.</b> In the Terminal, paste:</p>${cmdBox("ollama pull moondream")}`;
  if (!inExt) return `<div class="status"><i></i>Not running. Install Ollama from ollama.com, then run "ollama pull qwen2.5vl".</div>`;
  return `<p><b>Let's give me a brain.</b> It runs on your Chromebook, so your questions stay private.</p>
    <ol class="howto"><li>Open the <b>Terminal</b> app (Linux). No Linux yet? Turn it on in Settings &rarr; About ChromeOS &rarr; Developers.</li>
    <li>Click <b>Copy</b>, paste it in the Terminal with <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>V</kbd>, and press Enter.</li>
    <li>Wait until it says <b>Pip's brain is ready!</b> (5&ndash;10 minutes). I'll notice by myself.</li></ol>
    ${cmdBox(SETUP_CMD)}${copied ? `<p class="lbl" role="status">Copied! Now paste it in the Terminal.</p>` : ""}`;
};

/**
 * Wire up a container: renders the card, handles its buttons, and re-checks every few
 * seconds until a brain is ready. Returns a function that stops checking.
 */
export const mountBrain = (el: HTMLElement, onReady?: () => void) => {
  let b: BrainStatus | null = null, progress: number | null = null, copied = false, alive = true, wasReady = false;
  const draw = () => { if (b && alive) el.innerHTML = card(b, progress, copied); };
  const check = async () => {
    if (!alive) return;
    const before = JSON.stringify(b);
    b = await status().catch(() => b);
    if (before !== JSON.stringify(b)) copied = false;
    if (b && ready(b) && !wasReady) { wasReady = true; progress = null; onReady?.(); }
    draw();
  };
  el.addEventListener("click", async (e) => {
    const t = (e.target as Element).closest<HTMLElement>("[data-brain]");
    if (!t) return;
    if (t.dataset.brain === "copy") {
      await navigator.clipboard.writeText(t.dataset.cmd!).then(() => (copied = true), () => (copied = false));
      if (!copied) { const c = t.parentElement!.querySelector("code")!; getSelection()?.selectAllChildren(c); }
      draw();
    }
    if (t.dataset.brain === "download") {
      progress = 0; draw();
      const stop = await on<number>("pip:brain-progress", (f) => { progress = f; draw(); });
      try { await call("brain_download"); } catch (err) { progress = null; el.insertAdjacentHTML("beforeend", `<p class="lbl" role="alert">The download didn't start: ${esc(err)}</p>`); }
      finally { stop(); }
      await check();
    }
  });
  void check();
  const timer = setInterval(() => { if (!wasReady) void check(); }, 4000);
  return () => { alive = false; clearInterval(timer); };
};
