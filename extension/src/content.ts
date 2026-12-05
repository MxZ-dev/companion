// Puts Pip on the page. Pip, its tab, the ask bar and the snip overlay are extension frames
// inside a closed shadow root, so the page can't style them, read them or talk to them.
// This script is the window manager: it plays the part of src-tauri/src/windows.rs.

type Label = "pip" | "tab" | "ask" | "snip";
type Frame = { el: HTMLIFrameElement; ready: Promise<void>; done: () => void };

(async () => {
  if (window.top !== window || document.contentType !== "text/html") return;
  // an older copy (from before an extension update) may still be on the page
  document.querySelectorAll("pip-root").forEach((n) => n.remove());

  const tab: number = await chrome.runtime.sendMessage({ t: "whoami" });
  const host = document.createElement("pip-root");
  host.style.cssText = "all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647;display:block";
  const root = host.attachShadow({ mode: "closed" });
  document.documentElement.append(host);

  const STYLE: Record<Label, string> = {
    pip: "width:460px;height:400px",
    tab: "right:130px;bottom:0;width:420px;height:min(640px,100vh)",
    ask: "left:50%;top:16vh;transform:translateX(-50%);width:min(680px,100vw);height:430px",
    snip: "left:0;top:0;width:100vw;height:100vh",
  };
  const frames: Partial<Record<Label, Frame>> = {};
  const make = (label: Label) => {
    let done = () => {};
    const ready = new Promise<void>((r) => (done = r));
    const el = document.createElement("iframe");
    el.src = chrome.runtime.getURL(`${label}.html#tab=${tab}`);
    el.title = label === "pip" ? "Pip" : `Pip ${label}`;
    el.allow = "autoplay; language-model; clipboard-write";
    el.style.cssText = `position:fixed;border:0;margin:0;padding:0;background:transparent;color-scheme:light;pointer-events:none;${STYLE[label]};${label === "pip" ? "" : "display:none"}`;
    root.append(el);
    return (frames[label] = { el, ready, done });
  };
  const ensure = async (label: Label) => {
    const f = frames[label] ?? make(label);
    await Promise.race([f.ready, new Promise((r) => setTimeout(r, 3000))]);
    return f;
  };
  const visible = (label: Label) => !!frames[label] && frames[label]!.el.style.display !== "none";
  const show = (f: Frame) => { f.el.style.display = "block"; f.el.style.pointerEvents = "auto"; f.el.focus(); };
  const hide = (label: Label) => { const f = frames[label]; if (f) { f.el.style.display = "none"; f.el.style.pointerEvents = "none"; } };
  const emit = (event: string, payload?: unknown) => chrome.runtime.sendMessage({ t: "ev", tab, event, payload }).catch(() => {});

  /* ---------- Pip's position: offsets from the bottom-right corner, shared by every site ---------- */
  let pos = ((await chrome.storage.local.get("pos")).pos as { r: number; b: number }) ?? { r: 0, b: 0 };
  let saveT = 0;
  const place = () => {
    const el = frames.pip!.el;
    pos.r = Math.min(Math.max(pos.r, -40), innerWidth - 200);
    pos.b = Math.min(Math.max(pos.b, -40), innerHeight - 200);
    el.style.right = pos.r + "px";
    el.style.bottom = pos.b + "px";
  };
  make("pip");
  place();
  addEventListener("resize", place);

  /* ---------- the page only loses clicks where Pip or its bubble actually is ---------- */
  let rects: [number, number, number, number][] = [];
  addEventListener("pointermove", (e) => {
    const f = frames.pip!.el, b = f.getBoundingClientRect();
    const inside = rects.some(([x, y, w, h]) => e.clientX >= b.left + x && e.clientX <= b.left + x + w && e.clientY >= b.top + y && e.clientY <= b.top + y + h);
    f.style.pointerEvents = inside ? "auto" : "none";
  }, { capture: true, passive: true });

  // clicking the page closes the ask bar, like clicking away from a menu
  addEventListener("pointerdown", () => { if (visible("ask")) { hide("ask"); void emit("pip:mode", "rest"); } }, { capture: true });
  // stay out of the way of fullscreen videos and slides
  document.addEventListener("fullscreenchange", () => (host.style.display = document.fullscreenElement ? "none" : "block"));

  const onboarded = async () => ((await chrome.storage.local.get("db:settings"))["db:settings"] as { scope?: string | null } | undefined)?.scope != null;
  const needSetup = async () => {
    if (await onboarded()) return false;
    await chrome.runtime.sendMessage({ t: "open_onboard" }).catch(() => {});
    return true;
  };

  const run: Record<string, (a: any) => unknown> = {
    show_ask: async () => {
      if (await needSetup()) return;
      if (visible("ask")) { hide("ask"); return emit("pip:mode", "rest"); }
      hide("snip");
      show(await ensure("ask"));
      void emit("pip:ask-open");
      void emit("pip:mode", "listening");
    },
    show_snip: async (a) => {
      if (await needSetup()) return;
      hide("ask");
      show(await ensure("snip"));
      void emit("pip:snip-open", a.q ?? "");
      void emit("pip:mode", "listening");
    },
    hide_window: (a) => hide(a.label as Label),
    open_tab: async (a) => {
      show(await ensure("tab"));
      void emit("pip:tab-section", a.section ?? null);
      void emit("pip:tab", true);
    },
    close_tab: () => { hide("tab"); void emit("pip:tab", false); },
    toggle_tab: () => (visible("tab") ? run.close_tab({}) : run.open_tab({})),
    dock_pip: () => { pos = { r: 0, b: 0 }; place(); void chrome.storage.local.set({ pos }); void emit("pip:docked"); },
    set_hit_rects: (a) => { rects = a.list ?? []; },
    release_pointer: () => { frames.pip!.el.style.pointerEvents = "none"; },
    move_pip: (a) => {
      pos = { r: pos.r - a.dx, b: pos.b - a.dy };
      place();
      clearTimeout(saveT);
      saveT = window.setTimeout(() => chrome.storage.local.set({ pos }), 400);
    },
    hide_for_capture: async () => {
      hide("snip"); hide("ask");
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await new Promise((r) => setTimeout(r, 120));
    },
    capture_done: () => {},
  };

  chrome.runtime.onMessage.addListener((m, _s, reply) => {
    if (m?.t === "ready") { frames[m.label as Label]?.done(); return; }
    if (m?.t !== "win" || !run[m.cmd]) return;
    Promise.resolve(run[m.cmd](m.args ?? {})).then(() => reply(true), () => reply(false));
    return true;
  });
})();
