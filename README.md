# Pip

Pip is a small, private desktop buddy. It floats at the edge of your screen, keeps your notes, reminders and timers, and tells you what it thinks about whatever you show it. It runs on macOS, Windows and Linux.

- **Ask** with <kbd>Alt</kbd> + <kbd>B</kbd>. Try "set a 10 minute timer", "remind me to drink water at 3pm", "note: buy cake" or "put old-draft.docx in the trash". You can also just ask it a question.
- **Snip** with <kbd>Alt</kbd> + <kbd>S</kbd>. Drag a box over part of the screen, then choose Ask Pip, Save to tab or Cancel.
- **Click Pip** to open its tab, which holds Notes, Reminders, Snips, Compare, Look and Privacy. Drag Pip to move it, and double-click to dock it back to the edge.
- On desktops where global hotkeys don't work, such as many Wayland setups, use the tray icon.

## Privacy

- **First launch** asks whether Pip may talk out loud and what it may see: only snips, one window, or the whole screen. Until you finish this setup, Pip can't capture anything. The Rust side enforces this, not just the UI (see `src-tauri/src/capture.rs`).
- **Screenshots** stay in memory and are dropped right after Pip looks, unless you press **Save to tab**.
- **The brain is local:** it runs on [Ollama](https://ollama.com) on your computer.
- **Cloud AI (Claude) is opt-in for each question.** Pip asks before it sends anything, and only that one question (plus the snip or screenshot it's about) is sent.
- **Your Anthropic API key** is kept in the OS keychain. It is never written to disk by Pip, and it is never sent back to the UI.
- **Trashing a file** always shows a native confirmation first. On Windows and Linux you can undo it from Pip's bubble.
- **Forget everything** (in Privacy) deletes notes, reminders, saved snips and the API key.

## On a Chromebook: the Chrome extension

On a Chromebook, use the Chrome extension instead of the desktop app. It sits on your web pages, uses Chrome's own shortcuts, and can see the tab you're on. You get the same character, tab, notes, reminders, timers, snips, Compare and cloud AI. It can't trash files.

### Install it

1. Download **pip-chrome-extension** from the latest [build run](https://github.com/MxZ-dev/companion/actions) (scroll to **Artifacts**) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the unzipped folder, the one that contains `manifest.json`.
4. Pip's setup page opens. Pip then appears in the corner of every normal web page. Pages you already had open need a reload.

To use Pip:
- Press **Alt + B** to ask and **Alt + S** to snip. You can change these at `chrome://extensions/shortcuts`.
- Or click Pip's icon in the toolbar.
- Click Pip to open its tab. Drag Pip to move it, and double-click to put it back in the corner.

### Give it a brain

Pip sets up its own brain during setup. You can also do it later from **Privacy** in Pip's tab. It picks whichever of these works on your device:

1. **Chrome's built-in AI (Gemini Nano).** On devices that have it, such as Chromebook Plus and computers with 16 GB of RAM or a good GPU, Pip asks, "Can I download my brain?" Say yes, and Chrome downloads the model once, with a progress bar. Nothing else to install, and your questions never leave the device.
2. **Ollama in Linux.** On other Chromebooks, Pip shows one command with a **Copy** button. Paste it into the Linux **Terminal** (<kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>V</kbd>) and press Enter. The command:
   - installs Ollama
   - lets Chrome talk to it (`OLLAMA_ORIGINS`)
   - downloads the small `moondream` model

   Pip notices by itself when it's ready. If Ollama is already installed but blocks Chrome, Pip shows the shorter command that fixes just that.

Pip looks for Ollama at `127.0.0.1`, `localhost` and `penguin.linux.test`.

### Voice and sounds

Under **Look → Voice** you can:
- pick a voice preset (Squeaky, Bubbly, Soft or Calm) or any voice on your system
- set pitch and speed, then press **Try it**

Voices marked "online" are spoken by Google's servers, so Pip prefers voices that run on your device. When voice is off, Pip makes a soft little babble while its speech bubble types out. Sound effects play slightly higher and quicker, so they sound cuter.

### What's different from the desktop app

- Chrome doesn't let extensions run on its own pages (`chrome://`, the New Tab page and the Web Store), so Pip doesn't appear there.
- "What Pip can see" is either **only what I snip** or **this tab**. Pip can't see other apps or the whole screen.
- Your API key is stored in the extension's storage, not a system keychain.
- Notes, reminders and saved snips stay in this Chrome profile.
- School or work Chromebooks may block Developer mode, and with it unpacked extensions.

## Setting up the brain

Pip sets up its own brain. On first launch (or later in **Privacy > Pip's brain**), Pip explains what it will download and waits for you to click **Yes, set up my brain**. Then it:

1. downloads Ollama from ollama.com and installs it:
   - **macOS:** unzips the Ollama app into Applications (macOS 14 or newer).
   - **Windows:** runs Ollama's installer quietly, just for your user, so no admin rights are needed.
   - **Linux:** runs Ollama's install script; your system asks for your password.
2. starts Ollama.
3. downloads `gemma3:4b`, a small model that can look at snips (about 3 GB).

A progress bar shows each step. If Ollama is already installed, Pip only starts it and gets a model.

To do it by hand instead, install Ollama from https://ollama.com and run `ollama pull gemma3:4b` (or `qwen2.5vl` for a bigger, smarter model). You can pick the model in Privacy.

*(Optional)* For cloud answers, create an API key at https://console.anthropic.com and paste it in **Privacy > Cloud AI**. Cloud requests use `claude-opus-5-5` at low effort.

### The Chrome extension on a Mac or PC

The extension also works in Chrome on macOS and Windows. Chrome's built-in AI is usually available there, so the brain is one click. If it isn't, Pip shows a command for **Terminal** (Mac) or **PowerShell** (Windows) that installs Ollama, lets Chrome talk to it and gets a small model.

## Developing

You need Node 22 and Rust (stable). On Linux you also need the [Tauri system libraries](https://tauri.app/start/prerequisites/) plus `libxdo-dev libpipewire-0.3-dev libgbm-dev`.

```bash
npm install
```

```bash
npm run tauri dev
```

To run the tests:

```bash
npx vitest run && cargo test --manifest-path src-tauri/Cargo.toml
```

To build the Chrome extension into `extension/dist`:

```bash
npm run build:ext
```

You can also run `npm run dev` and open `http://localhost:1420/pip.html` (or `tab.html`, `ask.html`, `snip.html` or `onboard.html`) in a normal browser. Without Tauri, the windows use a small mock backend and talk to each other through `BroadcastChannel`.

### Layout

| Path | What it is |
|---|---|
| `pip.html`, `src/pages/pip.ts` | The floating character: states, bubble, effects, reminders, request router |
| `tab.html`, `src/pages/tab.ts` | Edge tab: notes, reminders, snips, compare, look, privacy |
| `ask.html`, `src/pages/ask.ts` | The Alt+B ask bar, with cloud consent |
| `snip.html`, `src/pages/snip.ts` | The Alt+S overlay |
| `onboard.html`, `src/pages/onboard.ts` | First-launch setup |
| `src/character/draw.js` | SVG character renderer (orb and figure, 9 moods, customisation) |
| `src/fx/` | Canvas particles and Mixkit sounds (`public/sounds`) |
| `src/lib/brain.ts` | Offline intent parsing: timers, reminders, alarms, notes, trash |
| `src/ext/`, `extension/` | Chrome extension: backend that stands in for Rust, content script (window manager), service worker, manifest |
| `src-tauri/src/` | Rust: storage, capture with scope checks, Ollama and Claude, trash, keychain, windows, hotkeys, tray |

## Platform notes

- **macOS:** the first capture triggers the Screen Recording permission prompt.
- **Linux (Wayland):** global hotkeys and screen capture depend on the compositor. Use the tray menu if hotkeys don't fire. X11 works fully.
- **Linux (speech):** WebKitGTK may not have a speech voice, so voice mode can be silent there.
- **Builds:** CI (`.github/workflows/build.yml`) builds unsigned installers for all three systems.

Sound effects are from [Mixkit](https://mixkit.co) under the Mixkit Sound Effects Free License.
