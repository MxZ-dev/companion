// Pip's quick, offline understanding of a request: timers, reminders, alarms,
// notes and trash are handled right here. Anything else goes to the AI.

export type Intent =
  | { kind: "timer"; ms: number; label: string }
  | { kind: "reminder"; text: string; due: number }
  | { kind: "alarm"; due: number }
  | { kind: "note"; text: string }
  | { kind: "trash"; name: string }
  | { kind: "ai"; needsScreen: boolean };

const UNIT: Record<string, number> = { s: 1000, m: 60000, h: 3600000 };

export const fmtDuration = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
};

export const durationIn = (text: string): number | null => {
  let total = 0, hit = false;
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*(seconds?|secs?|s\b|minutes?|mins?|m\b|hours?|hrs?|h\b)/gi)) {
    total += parseFloat(m[1]) * UNIT[m[2][0].toLowerCase()];
    hit = true;
  }
  if (/half an hour/i.test(text)) { total += 1800000; hit = true; }
  if (/\ban hour\b/i.test(text) && !hit) { total += 3600000; hit = true; }
  return hit ? total : null;
};

/** Parse "at 3pm", "15:30", "tomorrow 9am", "tonight", "in 20 minutes". Returns a timestamp. */
export const whenIn = (text: string, now = new Date()): number | null => {
  const t = text.toLowerCase();
  const rel = /\bin\b/.test(t) ? durationIn(t) : null;
  if (rel) return now.getTime() + rel;
  const d = new Date(now);
  const tm = t.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/);
  let h: number | null = null, min = 0;
  if (tm && (tm[3] || tm[2] || /\bat\b/.test(t))) {
    h = +tm[1];
    min = tm[2] ? +tm[2] : 0;
    if (tm[3] === "pm" && h < 12) h += 12;
    if (tm[3] === "am" && h === 12) h = 0;
    if (h > 23 || min > 59) h = null;
  }
  if (/tonight/.test(t) && h === null) h = 20;
  if (/morning/.test(t) && h === null) h = 9;
  if (/tomorrow/.test(t)) {
    d.setDate(d.getDate() + 1);
    if (h === null) h = 9;
  }
  if (h === null) return null;
  d.setHours(h, min, 0, 0);
  if (d.getTime() <= now.getTime() && !/tomorrow/.test(t)) {
    // "at 7" when it's already 9pm: a bare hour without am/pm probably means pm today, else tomorrow
    if (!tm?.[3] && h < 12 && h + 12 > now.getHours()) d.setHours(h + 12);
    else d.setDate(d.getDate() + 1);
  }
  return d.getTime();
};

export const SCREEN_WORDS =
  /\b(screen|this|that|these|those|here|poem|page|article|tab|window|recite|read (it|this)|on my|what am i (looking|reading)|see|explain this|compare|which one|my music|this song|playing)\b/i;

export const understand = (q: string, now = new Date()): Intent => {
  const l = q.trim().toLowerCase();
  if (/\btimer\b/.test(l) || /^(set )?(a )?\d+\s*(min|sec|hour)/.test(l)) {
    const ms = durationIn(l) ?? 25 * 60000;
    return { kind: "timer", ms, label: `${fmtDuration(ms)} timer` };
  }
  if (/\bremind me\b/.test(l)) {
    const m = q.match(/remind me (?:to |about )?(.+?)(?:\s+(?:at|on|in|tomorrow|tonight)\b.*)?$/i);
    const text = (m?.[1] ?? q).trim().replace(/[.!]$/, "");
    const due = whenIn(l, now) ?? now.getTime() + 3600000;
    return { kind: "reminder", text: text.charAt(0).toUpperCase() + text.slice(1), due };
  }
  if (/\balarm\b/.test(l) || /^wake me/.test(l)) {
    return { kind: "alarm", due: whenIn(l.includes(" at ") ? l : l.replace(/(\d)/, "at $1"), now) ?? now.getTime() + 8 * 3600000 };
  }
  if (/^(note|jot|write down|save a note|remember that)\b/.test(l)) {
    const text = q.replace(/^(note|jot( down)?|write down|save a note|remember that)\s*(that|:)?\s*/i, "").trim();
    return { kind: "note", text: text || q };
  }
  const tr = q.match(/(?:put|move|send|throw)\s+(.+?)\s+(?:in|into|to)\s+(?:the\s+)?(?:trash|bin|recycle bin)/i)
    ?? q.match(/(?:trash|delete|bin)\s+(?:the\s+)?(?:file\s+)?["']?([^"']+?)["']?$/i);
  if (tr) return { kind: "trash", name: tr[1].replace(/^(the|my)\s+(file\s+)?/i, "").replace(/["']/g, "").trim() };
  return { kind: "ai", needsScreen: SCREEN_WORDS.test(l) };
};

export const fmtWhen = (ts: number, now = new Date()) => {
  const d = new Date(ts);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const day = new Date(now); day.setHours(0, 0, 0, 0);
  const diff = Math.floor((d.getTime() - day.getTime()) / 86400000);
  if (diff === 0) return `today ${time}`;
  if (diff === 1) return `tomorrow ${time}`;
  return `${d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })} ${time}`;
};
