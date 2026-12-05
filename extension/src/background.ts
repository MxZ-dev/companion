// Pip's service worker: shortcuts, the toolbar button, first-run setup and reminder alarms.
// Everything else runs in Pip's own frames (src/ext/backend.ts).

import type { Rem } from "../../src/lib/api";
import { fireDueNow } from "../../src/ext/remind";

const L = chrome.storage.local;
const ONBOARD = chrome.runtime.getURL("onboard.html");
const PAGES = ["http://*/*", "https://*/*"];

const openOnboard = async () => {
  const [t] = await chrome.tabs.query({ url: ONBOARD });
  if (t?.id) {
    await chrome.tabs.update(t.id, { active: true });
    await chrome.windows.update(t.windowId, { focused: true });
  } else await chrome.tabs.create({ url: ONBOARD });
};

/** Put Pip into tabs that were already open (on install, or after an update). */
const injectAll = async () => {
  for (const t of await chrome.tabs.query({ url: PAGES })) {
    if (t.id && !t.discarded) await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ["content.js"] }).catch(() => {});
  }
};

/** Ask the content script in a tab to open a Pip window, injecting it first if needed. */
const toTab = async (tabId: number | undefined, cmd: string) => {
  if (tabId === undefined) return;
  const msg = { t: "win", cmd, args: {} };
  try { return await chrome.tabs.sendMessage(tabId, msg); } catch { /* not injected yet */ }
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
    await new Promise((r) => setTimeout(r, 400));
    return await chrome.tabs.sendMessage(tabId, msg);
  } catch {
    chrome.notifications.create("nopage", {
      type: "basic", iconUrl: chrome.runtime.getURL("icons/128.png"), title: "Pip",
      message: "I can't open on this page (Chrome keeps its own pages private). Try me on a normal website.",
    });
  }
};

chrome.runtime.onInstalled.addListener(async (d) => {
  if (d.reason === "install") await openOnboard();
  await injectAll();
  await syncAlarms();
});
chrome.runtime.onStartup.addListener(() => void syncAlarms());

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (m?.t === "whoami") { reply(sender.tab?.id ?? -1); return; }
  if (m?.t === "open_onboard") { void openOnboard(); reply(true); return; }
});

chrome.commands.onCommand.addListener((cmd, tab) => void toTab(tab?.id, cmd === "snip" ? "show_snip" : "show_ask"));
chrome.action.onClicked.addListener((tab) => void toTab(tab.id, "show_ask"));

/* ---------- reminders: one alarm per reminder, plus a once-a-minute backstop ---------- */
async function syncAlarms() {
  const rems = ((await L.get("db:rems"))["db:rems"] ?? []) as Rem[];
  for (const a of await chrome.alarms.getAll()) if (a.name.startsWith("rem:")) await chrome.alarms.clear(a.name);
  for (const r of rems) if (!r.done && !r.fired) await chrome.alarms.create("rem:" + r.id, { when: Math.max(r.due, Date.now() + 1000) });
  if (!(await chrome.alarms.get("tick"))) await chrome.alarms.create("tick", { periodInMinutes: 1 });
}
chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && c["db:rems"]) void syncAlarms(); });

chrome.alarms.onAlarm.addListener(async () => {
  const lines = await fireDueNow();
  if (!lines.length) return;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (tab?.id) chrome.runtime.sendMessage({ t: "ev", tab: tab.id, event: "pip:ding", payload: lines[0] }).catch(() => {});
});

chrome.notifications.onClicked.addListener((id) => chrome.notifications.clear(id));
