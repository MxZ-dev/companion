import { describe, expect, it } from "vitest";
import { allowed, pickModel, claudeBody, claudeText, ollamaLines, fireDue, dingLine } from "./logic";
import type { Rem } from "../lib/api";

describe("privacy scope", () => {
  it("sees nothing before setup", () => {
    expect(allowed(null, "region")).toBe(false);
    expect(allowed(undefined, "window")).toBe(false);
  });
  it("snip scope only allows snips", () => {
    expect(allowed("snip", "region")).toBe(true);
    expect(allowed("snip", "window")).toBe(false);
  });
  it("tab scope allows snips and the tab", () => {
    expect(allowed("window", "region")).toBe(true);
    expect(allowed("window", "window")).toBe(true);
  });
  it("unknown scope allows nothing", () => expect(allowed("everything", "region")).toBe(false));
});

describe("model choice", () => {
  it("needs a vision model for pictures", () => {
    expect(pickModel(["llama3.2:3b"], true)).toBeUndefined();
    expect(pickModel(["llama3.2:3b", "moondream:latest"], true)).toBe("moondream:latest");
  });
  it("falls back to any model for text", () => expect(pickModel(["llama3.2:3b"], false)).toBe("llama3.2:3b"));
});

describe("Claude request", () => {
  it("puts the image before the text and keeps Pip's settings", () => {
    const b = claudeBody("what is this?", ["AAAA"], "persona");
    expect(b.model).toBe("claude-opus-5-5");
    expect(b.fallbacks).toBe("default");
    expect(b.output_config.effort).toBe("low");
    expect(b.messages[0].content[0]).toMatchObject({ type: "image", source: { media_type: "image/png", data: "AAAA" } });
    expect(b.messages[0].content[1]).toMatchObject({ type: "text", text: "what is this?" });
  });
  it("handles refusals and empty replies", () => {
    expect(claudeText({ stop_reason: "refusal", content: [] })).toMatch(/can't help/);
    expect(() => claudeText({ stop_reason: "end_turn", content: [] })).toThrow();
    expect(claudeText({ stop_reason: "end_turn", content: [{ type: "text", text: "Hi!" }] })).toBe("Hi!");
  });
});

describe("Ollama stream", () => {
  it("splits lines and keeps the unfinished one", () => {
    const [out, rest] = ollamaLines('{"message":{"content":"Hel"}}\n{"message":{"content":"lo"}}\n{"message":{"con');
    expect(out).toEqual(["Hel", "lo"]);
    expect(rest).toBe('{"message":{"con');
  });
});

describe("reminders", () => {
  const now = 1_000_000;
  const rems: Rem[] = [
    { id: 1, t: "5 min timer", due: now - 1, kind: "timer", done: false },
    { id: 2, t: "drink water", due: now - 1, kind: "rem", done: false },
    { id: 3, t: "later", due: now + 60_000, kind: "rem", done: false },
  ];
  it("rings what's due, drops timers and marks reminders", () => {
    const { due, left } = fireDue(rems, now);
    expect(due.map((r) => r.id)).toEqual([1, 2]);
    expect(left.map((r) => r.id)).toEqual([2, 3]);
    expect(left[0].fired).toBe(true);
    expect(fireDue(left, now).due).toEqual([]);
    expect(dingLine(rems[0])).toMatch(/Ding/);
  });
});
