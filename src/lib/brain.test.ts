import { describe, expect, it } from "vitest";
import { durationIn, understand, whenIn } from "./brain";

const now = new Date(2026, 11, 5, 14, 0, 0); // Sat 5 Dec 2026, 2:00 PM

describe("durations", () => {
  it("reads mixed units", () => {
    expect(durationIn("1 hour 30 minutes")).toBe(90 * 60000);
    expect(durationIn("10 sec")).toBe(10000);
    expect(durationIn("nothing")).toBeNull();
  });
});

describe("times", () => {
  it("at 3pm is today", () => expect(new Date(whenIn("at 3pm", now)!).getHours()).toBe(15));
  it("at 9am already passed means tomorrow", () => {
    const d = new Date(whenIn("at 9am", now)!);
    expect(d.getDate()).toBe(6);
    expect(d.getHours()).toBe(9);
  });
  it("bare 'at 7' in the afternoon means 7pm", () => expect(new Date(whenIn("at 7", now)!).getHours()).toBe(19));
  it("tomorrow defaults to 9am", () => {
    const d = new Date(whenIn("tomorrow", now)!);
    expect([d.getDate(), d.getHours()]).toEqual([6, 9]);
  });
  it("in 20 minutes", () => expect(whenIn("in 20 minutes", now)).toBe(now.getTime() + 20 * 60000));
});

describe("understand", () => {
  it("timer", () => expect(understand("Set a 10 second timer", now)).toMatchObject({ kind: "timer", ms: 10000 }));
  it("reminder", () => {
    const i = understand("Remind me to drink water at 3pm", now);
    expect(i).toMatchObject({ kind: "reminder", text: "Drink water" });
    if (i.kind === "reminder") expect(new Date(i.due).getHours()).toBe(15);
  });
  it("alarm", () => {
    const i = understand("set an alarm for 7:30 am", now);
    expect(i.kind).toBe("alarm");
    if (i.kind === "alarm") expect(new Date(i.due).getMinutes()).toBe(30);
  });
  it("note", () => expect(understand("Note: buy a birthday card for Mia", now)).toMatchObject({ kind: "note", text: "buy a birthday card for Mia" }));
  it("trash", () => expect(understand("Put old-draft.docx in the trash", now)).toMatchObject({ kind: "trash", name: "old-draft.docx" }));
  it("screen question", () => expect(understand("Recite the poem on my screen", now)).toMatchObject({ kind: "ai", needsScreen: true }));
  it("plain question", () => expect(understand("Why is the sky blue?", now)).toMatchObject({ kind: "ai", needsScreen: false }));
});
