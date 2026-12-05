// Ringing reminders and timers in the extension. Both the service worker (on an alarm)
// and Pip's frame in the visible tab (every second, for exact timers) call this.

import type { Rem } from "../lib/api";
import { fireDue, dingLine } from "./logic";

export const fireDueNow = async (): Promise<string[]> => {
  const L = chrome.storage.local, k = "db:rems";
  const rems = ((await L.get(k))[k] ?? []) as Rem[];
  const { due, left } = fireDue(rems);
  if (!due.length) return [];
  await L.set({ [k]: left });
  const look = (await L.get("db:look"))["db:look"] as { name?: string } | undefined;
  const lines = due.map(dingLine);
  due.forEach((r, i) =>
    chrome.notifications.create("rem:" + r.id, { type: "basic", iconUrl: chrome.runtime.getURL("icons/128.png"), title: look?.name || "Pip", message: lines[i], priority: 2 }),
  );
  chrome.runtime.sendMessage({ t: "ev", tab: "all", event: "pip:data", payload: "rems" }).catch(() => {});
  return lines;
};
