import { describe, expect, it } from "vitest";
import { gapsIn } from "@/lib/perfume-gaps";
import { matchTaste, type Judged } from "@/lib/perfume-match";
import { goesBy, noteScores } from "@/lib/perfume-taste";
import { chipsOf, FEELS, WEARS, type NotesByPhase, type Shelf } from "@/lib/perfumes";

type Version = Parameters<typeof goesBy>[0];
const VAULT = "The Essence Vault";
const one = (id: number, house: string, rating: number | null, extra: Partial<Version> = {}): Version => ({ id, name: "Sauvage", house, rating, originalId: null, shelf: "tried", intense: false, feel: [], ...extra });
/** Which of them his taste goes by. */
const counted = (...all: Version[]) => all.filter((perfume) => goesBy(perfume, all).counts).map(({ id }) => id);

describe("which version his taste goes by", () => {
  it("is the one he rates highest, and the original when they're level", () => {
    expect(counted(one(1, "Dior", 4), one(2, VAULT, 1.5))).toEqual([1]);
    expect(counted(one(1, "Dior", 2), one(2, VAULT, 4))).toEqual([2]);
    expect(counted(one(1, "Dior", 3), one(2, VAULT, 3))).toEqual([1]);
    expect(goesBy(one(2, VAULT, 1.5), [one(1, "Dior", 4), one(2, VAULT, 1.5)])).toEqual({ counts: false, other: 1, cheap: false });
    expect(goesBy(one(1, "Dior", 4), [one(1, "Dior", 4), one(2, VAULT, 1.5)])).toEqual({ counts: true, other: 2, cheap: false });
  });

  it("knows a version with another name by its link", () => {
    const original = one(1, "Tom Ford", 3.5, { name: "Tobacco Vanille" });
    const copy = one(2, VAULT, 1.5, { name: "Tobacco and Vanilla" });
    expect(counted(original, copy)).toEqual([1, 2]);
    expect(counted(original, { ...copy, originalId: 1 })).toEqual([1]);
  });

  it("is Essence Vault's while the original isn't rated, unless it smells cheap", () => {
    expect(counted(one(2, VAULT, 4))).toEqual([2]);
    expect(counted(one(2, VAULT, 1.5, { feel: ["Smells cheap"] }))).toEqual([]);
    // Stars from before he put it back on To try say nothing.
    expect(counted(one(1, "Dior", 5, { shelf: "try" }), one(2, VAULT, 2))).toEqual([1, 2]);
    // Rated above the original, it's the smell he likes.
    expect(counted(one(1, "Dior", 2), one(2, VAULT, 4, { feel: ["Smells cheap"] }))).toEqual([2]);
  });

  it("is one of Essence Vault's two lines, not both", () => {
    expect(counted(one(2, VAULT, 4), one(3, VAULT, 2, { intense: true }))).toEqual([2]);
    expect(counted(one(2, VAULT, 4), one(3, VAULT, 4, { intense: true }))).toEqual([3]);
    expect(counted(one(2, VAULT, 2), one(3, VAULT, 4, { intense: true, feel: ["Smells cheap"] }))).toEqual([2]);
  });

  it("keeps the other one's stars and notes out of every figure", () => {
    const notes = (names: string[], said: 1 | 0 | -1 = 0): NotesByPhase => ({ top: names.map((name) => ({ name, family: null, said })), heart: [], base: [] });
    const rated = (id: number, rating: number, names: string[], counts = true, said: 1 | 0 | -1 = 0): Judged & { name: string; house: string; originalId: null } => ({ id, title: `P${id}`, name: `P${id}`, house: "", originalId: null, shelf: "tried", rating, buyAgain: null, notes: notes(names, said), goesBy: { counts, other: null, cheap: false } });
    const liked = [1, 2, 3, 4, 5].map((id) => rated(id, 4, ["Tobacco", "Vanilla"]));
    const copy = rated(6, 0.5, ["Tobacco", "Vanilla"], false, -1);
    expect(noteScores([...liked, copy])).toEqual(noteScores(liked));
    expect(matchTaste(notes(["Tobacco"]), [...liked, copy])).toEqual(matchTaste(notes(["Tobacco"]), liked));
    expect(matchTaste(notes(["Tobacco"]), [...liked.slice(1), copy])).toBeNull();
  });
});

describe("what he has nothing good for", () => {
  const bottle = (title: string, shelf: Shelf, rating: number | null, wear: string[], wearByClaude: string[] = []) => ({ title, shelf, rating, wear, wearByClaude });
  const whens = (...all: Parameters<typeof gapsIn>[0]) => gapsIn(all).map(({ when }) => when);

  it("is everything without a bottle, the most usual first", () => {
    expect(whens()).toHaveLength(14);
    expect(whens()[0]).toBe("Everyday");
  });

  it("is filled by one he owns and rates three stars, whoever ticked it", () => {
    expect(whens(bottle("A", "own", 3, ["Everyday"]))).not.toContain("Everyday");
    expect(whens(bottle("A", "own", 3, [], ["Uni"]))).not.toContain("Uni");
    expect(whens(bottle("A", "tried", 5, ["Uni"]))).toContain("Uni");
    // One he owns and doesn't like is a smaller gap than nothing at all.
    const gaps = gapsIn([bottle("A", "own", 2.5, ["Everyday"]), bottle("B", "own", null, ["Uni"])]);
    expect(gaps.slice(-2)).toEqual([{ when: "Everyday", badly: ["A"], toTry: [] }, { when: "Uni", badly: ["B"], toTry: [] }]);
  });

  it("takes a season and a time of day together", () => {
    const left = whens(bottle("Warm", "own", 5, ["Winter", "Autumn", "Evening"]), bottle("Light", "own", 4, ["Summer"]));
    expect(left).toEqual(expect.arrayContaining(["Winter days", "Autumn days", "Spring evenings"]));
    for (const filled of ["Winter evenings", "Summer days", "Summer evenings"]) expect(left).not.toContain(filled);
    expect(whens(bottle("Any day", "own", 4, ["Day"])).filter((when) => when.endsWith("days"))).toEqual([]);
  });

  it("names what waits on To try, and never his own categories", () => {
    const gaps = gapsIn([bottle("Fresh", "try", null, [], ["Gym", "Wedding"])]);
    expect(gaps.find(({ when }) => when === "Gym")!.toTry).toEqual(["Fresh"]);
    expect(gaps.map(({ when }) => when)).not.toContain("Wedding");
  });
});

it("a tap of his own is there for as long as a perfume has it", () => {
  const chips = chipsOf([{ feel: ["Powdery", "Too sweet"], wear: ["Gym"], wearByClaude: ["Wedding"] }]);
  expect(chips).toEqual({ feel: [...FEELS, "Powdery"], wear: [...WEARS, "Wedding"] });
  expect(chipsOf([])).toEqual({ feel: [...FEELS], wear: [...WEARS] });
});
