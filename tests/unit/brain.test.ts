import { describe, expect, it } from "vitest";
import { BRAIN_TEXT_MAX, brainHref, comesBackOn, kindOfShelf, lessonToShow, splitNote } from "@/lib/brain";

describe("a captured note", () => {
  it("keeps its first line as the sentence and the rest under it", () => {
    expect(splitNote("  A bus app\n\nWith live times.\n")).toEqual({ text: "A bus app", note: "With live times." });
    expect(splitNote("A bus app")).toEqual({ text: "A bus app", note: "" });
  });

  it("is kept whole in the note when the first line is too long", () => {
    const long = "word ".repeat(100).trim();
    const { text, note } = splitNote(long);
    expect(text.length).toBeLessThanOrEqual(BRAIN_TEXT_MAX);
    expect(text.endsWith("…")).toBe(true);
    expect(note).toBe(long);
  });
});

describe("the lesson of the day", () => {
  const lesson = (id: number, lastShownOn: string | null, stillTrueCount = 0) => ({ id, lastShownOn, stillTrueCount });
  const today = "2026-12-24";

  it("comes back later each time it still holds", () => {
    expect([0, 1, 2, 3, 4, 9].map((count) => comesBackOn(lesson(1, "2026-12-01", count)))).toEqual(["2026-12-04", "2026-12-08", "2026-12-15", "2026-12-31", "2027-01-30", "2027-01-30"]);
    expect(comesBackOn(lesson(1, null))).toBeNull();
  });

  it("is one that was never shown, then the one shown longest ago", () => {
    expect(lessonToShow([lesson(1, "2026-12-01"), lesson(2, null), lesson(3, null)], today)?.id).toBe(2);
    expect(lessonToShow([lesson(1, "2026-12-10"), lesson(2, "2026-12-01"), lesson(3, "2026-12-05")], today)?.id).toBe(2);
  });

  it("stays the same all day, and there is none while every one is too recent", () => {
    expect(lessonToShow([lesson(1, null), lesson(2, today)], today)?.id).toBe(2);
    expect(lessonToShow([lesson(1, "2026-12-22"), lesson(2, "2026-12-01", 3)], today)).toBeNull();
    expect(lessonToShow([], today)).toBeNull();
  });
});

it("gives each kind its shelf", () => {
  expect(brainHref({ id: 4, kind: "memory" })).toBe("/brain/memories/4");
  expect([kindOfShelf("lessons"), kindOfShelf("media")]).toEqual(["lesson", undefined]);
});
