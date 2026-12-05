// "Pip's brain" card, shared by the setup page and the Privacy section of Pip's tab.
// It shows what's working and, if nothing is, offers the easiest way to get a brain:
// - desktop app (Mac, Windows, Linux): one button. Pip asks, then installs Ollama and a model itself.
// - Chrome: the built-in AI (one click, asks first), or Ollama with one pasted command for this OS.

import { call, on, esc, inExt } from "../lib/api";

export type BrainStatus = {
  nano: { state: "unavailable" | "downloadable" | "downloading" | "available"; images: boolean };
  ollama: { running: boolean; blocked: boolean; models: string[] };
};

/** Everything a Chromebook needs, in one line: install Ollama, let Chrome talk to it, get a small vision model. */
export const SETUP_CMD = String.raw`sudo apt-get install -y zstd curl && curl -fsSL https://ollama.com/install.sh | sh && sudo mkdir -p /etc/systemd/system/ollama.service.d && printf '[Service]\nEnvironment="OLLAMA_ORIGINS=chrome-extension://*"\n' | sudo tee /etc/systemd/system/ollama.service.d/pip.conf >/dev/null && sudo systemctl daemon-reload && sudo systemctl restart ollama && sleep 3 && ollama pull moondream && echo "Pip's brain is ready!"`;
const ORIGIN_CMD_LINUX = String.raw`sudo mkdir -p /etc/systemd/system/ollama.service.d && printf '[Service]\nEnvironment="OLLAMA_ORIGINS=chrome-extension://*"\n' | sudo tee /etc/systemd/system/ollama.service.d/pip.conf >/dev/null && sudo systemctl daemon-reload && sudo systemctl restart ollama`;

/** Chrome on a Mac: the Ollama app, allowed to talk to Chrome, plus a small model. */
const MAC_CMD = String.raw`curl -fL -o /tmp/Ollama.zip https://ollama.com/download/Ollama-darwin.zip && ditto -x -k /tmp/Ollama.zip /Applications && launchctl setenv OLLAMA_ORIGINS "chrome-extension://*" && open -g -a Ollama && sleep 10 && curl -s http://localhost:11434/api/pull -d '{"model":"moondream","stream":false}' && echo "Pip's brain is ready!"`;
const MAC_ORIGIN = String.raw`launchctl setenv OLLAMA_ORIGINS "chrome-extension://*" && osascript -e 'quit app "Ollama"' && sleep 2 && open -g -a Ollama`;
/** Chrome on Windows (PowerShell): Ollama's installer, quietly, for this user only. */
const WIN_CMD = String.raw`$env:OLLAMA_ORIGINS='chrome-extension://*'; [Environment]::SetEnvironmentVariable('OLLAMA_ORIGINS','chrome-extension://*','User'); iwr https://ollama.com/download/OllamaSetup.exe -OutFile "$env:TEMP\OllamaSetup.exe"; Start-Process "$env:TEMP\OllamaSetup.exe" -ArgumentList '/SP- /VERYSILENT /SUPPRESSMSGBOXES /NORESTART' -Wait; Get-Process ollama* -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Process "$env:LOCALAPPDATA\Programs\Ollama\ollama app.exe"; Start-Sleep 10; irm http://localhost:11434/api/pull -Method Post -Body '{"model":"moondream","stream":false}'; "Pip's brain is ready!"`;
const WIN_ORIGIN = String.raw`$env:OLLAMA_ORIGINS='chrome-extension://*'; [Environment]::SetEnvironmentVariable('OLLAMA_ORIGINS','chrome-extension://*','User'); Get-Process ollama* -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Process "$env:LOCALAPPDATA\Programs\Ollama\ollama app.exe"`;

type OS = "mac" | "win" | "cros" | "linux";
export const OS: OS = /Mac/.test(navigator.userAgent) ? "mac" : /Win/.test(navigator.userAgent) ? "win" : /CrOS/.test(navigator.userAgent) ? "cros" : "linux";

/** Desktop: what Pip is doing while it sets itself up. */
export type SetupStep = { stage: "start" | "download" | "install" | "model" | "done"; f: number | null };
const STAGE: Record<SetupStep["stage"], string> = {
  start: "Waking Ollama up...",
  download: "Downloading Ollama...",
  install: OS === "mac" ? "Putting Ollama in Applications..." : OS === "win" ? "Installing Ollama..." : "Installing Ollama (type your password if asked)...",
  model: "Downloading a model that can see...",
  done: "All set!",
};

export const status = async (): Promise<BrainStatus> =>
  inExt
    ? call<BrainStatus>("brain_status")
    : { nano: { state: "unavailable", images: false }, ollama: { blocked: false, ...(await call<{ running: boolean; models: string[] }>("ollama_status")) } };

export const ready = (b: BrainStatus) => b.nano.state === "available" || (b.ollama.running && !b.ollama.blocked && b.ollama.models.length > 0);

const ok = (t: string) => `<div class="status"><i class="on"></i>${t}</div>`;
const cmdBox = (cmd: string) =>
  `<div class="cmd"><code>${esc(cmd)}</code><button class="btn" data-brain="copy" data-cmd="${esc(cmd)}">Copy</button></div>`;

const term = OS === "win" ? `<b>PowerShell</b> (Start menu, type PowerShell)` : OS === "mac" ? `<b>Terminal</b> (Spotlight, type Terminal)` : `<b>Terminal</b> app`;
const pasteKey = OS === "mac" ? `<kbd>Cmd</kbd> + <kbd>V</kbd>` : OS === "win" ? `<kbd>Ctrl</kbd> + <kbd>V</kbd>` : `<kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>V</kbd>`;
const setupCmd = OS === "mac" ? MAC_CMD : OS === "win" ? WIN_CMD : SETUP_CMD;
const originCmd = OS === "mac" ? MAC_ORIGIN : OS === "win" ? WIN_ORIGIN : ORIGIN_CMD_LINUX;

const bar = (label: string, f: number | null) =>
  `<p>${label}${f === null ? "" : ` ${Math.round(f * 100)}%`}</p><div class="pbar${f === null ? " busy" : ""}"><i style="width:${Math.round((f ?? 0.3) * 100)}%"></i></div>`;

/** Desktop app: ask first, then Pip does everything itself. */
const desktopCard = (b: BrainStatus, step: SetupStep | null, err: string) => {
  if (step && step.stage !== "done") return bar(STAGE[step.stage], step.f) + `<p class="lbl">You can keep using your computer. I'll say when I'm ready.</p>`;
  const ol = b.ollama, fail = err ? `<p class="lbl" role="alert">${esc(err)}</p>` : "";
  if (ol.running) return `<p><b>Ollama is running, but I need a model that can see.</b> It's a one-time download of about 3 GB, from ollama.com.</p>
    <button class="btn" data-brain="install">Download it</button>${fail}`;
  return `<p><b>Let's give me a brain.</b> With your OK, I'll download <b>Ollama</b> from ollama.com and a small model that can see (about 4 GB in all). It runs on this computer, so your questions stay private.</p>
    ${OS === "linux" ? `<p class="lbl">Your computer will ask for your password to install it.</p>` : ""}
    <button class="btn" data-brain="install">Yes, set up my brain</button>${fail}`;
};

/** The card's HTML for the current status. `progress` is 0..1 while Chrome's model downloads. */
export const card = (b: BrainStatus, progress: number | null, copied: boolean, step: SetupStep | null = null, err = "") => {
  const parts: string[] = [];
  const nano = b.nano.state, ol = b.ollama;
  if (nano === "available") parts.push(ok(`Chrome's built-in AI is ready${b.nano.images ? "" : " (it can't look at pictures here)"}. Nothing leaves this device.`));
  if (ol.running && !ol.blocked && ol.models.length) parts.push(ok(`Ollama is running with ${ol.models.length} model${ol.models.length > 1 ? "s" : ""}.`));
  if (parts.length) return parts.join("");
  if (!inExt) return desktopCard(b, step, err);

  if (progress !== null || nano === "downloading")
    return bar("Downloading my brain...", progress ?? 0) + `<p class="lbl">Keep Chrome open. It only downloads once.</p>`;
  if (nano === "downloadable")
    return `<p><b>Chrome can give me a brain that lives on this device.</b> It's a one-time download of a few GB. After that, nothing you ask leaves your computer.</p>
      <button class="btn" data-brain="download">Download my brain</button>`;
  if (ol.running && ol.blocked)
    return `<p><b>Ollama is running, but Chrome isn't allowed to talk to it yet.</b> Open ${term}, paste this with ${pasteKey} and press Enter:</p>${cmdBox(originCmd)}${copied ? `<p class="lbl" role="status">Copied! I'll notice by myself once it's done.</p>` : ""}`;
  if (ol.running && !ol.models.length)
    return `<p><b>Ollama is running but has no model yet.</b> In ${term}, paste:</p>${cmdBox("ollama pull moondream")}`;
  if (OS === "mac" || OS === "win")
    return `<p><b>Let's give me a brain.</b> It runs on your computer, so your questions stay private.</p>
    <ol class="howto"><li>Open ${term}.</li>
    <li>Click <b>Copy</b>, paste it with ${pasteKey}, and press Enter. It downloads Ollama from ollama.com and a small model.</li>
    <li>Wait until it says <b>Pip's brain is ready!</b> (5&ndash;10 minutes). I'll notice by myself.</li></ol>
    ${cmdBox(setupCmd)}${copied ? `<p class="lbl" role="status">Copied! Now paste it in ${OS === "win" ? "PowerShell" : "Terminal"}.</p>` : ""}
    <p class="lbl">Rather not paste commands? Pip's desktop app sets up its brain with one click.</p>`;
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
  let step: SetupStep | null = null, err = "";
  const draw = () => { if (b && alive) el.innerHTML = card(b, progress, copied, step, err); };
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
    if (t.dataset.brain === "install") {
      err = ""; step = { stage: "start", f: null }; draw();
      const stop = await on<SetupStep>("pip:brain-setup", (s) => { step = s; draw(); });
      try { await call("install_brain"); } catch (e) { err = `That didn't work: ${e}`; }
      finally { stop(); step = null; }
      await check();
    }
  });
  void check();
  const timer = setInterval(() => { if (!wasReady) void check(); }, 4000);
  return () => { alive = false; clearInterval(timer); };
};
