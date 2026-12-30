import { describe, expect, it } from "vitest";
import { contrast } from "@/lib/accent";
import { blend, scentColours, scentStyle } from "@/lib/perfume-colours";
import { countedAs, noteLook } from "@/lib/perfume-notes";
import { NOTE_PICTURES } from "@/lib/perfume-pictures";
import { besideOf, bottleOf, SHAPES, vaultLook, VIAL } from "@/lib/perfume-shapes";
import { matchTaste, type Judged } from "@/lib/perfume-match";
import { larp } from "@/lib/perfume-larp";
import { inPlainWords, strengthInWords } from "@/lib/perfume-words";
import { character, closest, compareNotes, noteScores, taste } from "@/lib/perfume-taste";
import { perfumeLook, SHAPE_NAMES, type NotesByPhase, type Shelf } from "@/lib/perfumes";

const refs = (names: string[]) => names.map((name) => ({ name, family: null, said: 0 as const }));
const notesOf = (top: string[], heart: string[] = [], base: string[] = []): NotesByPhase => ({ top: refs(top), heart: refs(heart), base: refs(base) });
const SOME = ["Bergamot", "Lemon", "Sea Water", "Green Notes", "Mint", "Lavender", "Pineapple", "Black Cherry", "Blackcurrant", "Vanilla", "Dark Chocolate", "Cotton Candy", "Cinnamon", "Pepper", "Saffron", "Rose", "Jasmine", "Tuberose", "Cedar", "Oud", "Birch", "Oakmoss", "Patchouli", "Amber", "Myrrh", "Incense", "Tobacco", "Musk", "Ambroxan", "Leather", "Iris", "Coffee"];

describe("a note's look", () => {
  it("is its own, or that of the note in its name", () => {
    expect(noteLook({ name: "Cherry Liqueur", family: null }).picture).toBe("liqueur");
    expect(noteLook({ name: "Calabrian Bergamot", family: "citrus" })).toEqual(noteLook({ name: "Bergamot", family: null }));
    expect(noteLook({ name: "Black Pepper", family: "spicy" }).picture).toBe("corns");
    expect(noteLook({ name: "Bourbon Vanilla", family: null }).family).toBe("sweet");
  });

  it("falls back on the kind of smell the database says it is, so nothing is a question mark", () => {
    expect(noteLook({ name: "Zzyzx", family: "gourmand" }).family).toBe("sweet");
    expect(noteLook({ name: "Zzyzx", family: "leather" }).family).toBe("smoke");
    expect(noteLook({ name: "Apple Blossom", family: null }).family).toBe("floral");
    expect(noteLook({ name: "Fig Leaf", family: null }).family).toBe("green");
    for (const family of ["", "nonsense", null]) expect(NOTE_PICTURES[noteLook({ name: "Zzyzx", family }).picture]).toBeTruthy();
  });

  it("is counted with the others of its kind", () => {
    expect(["Black Cherry", "Sour Cherry", "Cherry"].map(countedAs)).toEqual(["Cherry", "Cherry", "Cherry"]);
    expect(countedAs("Sicilian Lemon Zest")).toBe("Lemon");
    expect(countedAs("Pink Pepper")).toBe("Pink Pepper");
    expect(countedAs("Zzyzx")).toBe("Zzyzx");
  });
});

describe("a page's colours", () => {
  // Quiet text on a perfume's page, --ink-2 in perfumes.css.
  const QUIET = { light: "#26314a", dark: "#d3dae6" };

  it("always let quiet text be read, whatever is in it", () => {
    const sets = [...SOME.map((name) => notesOf([name], [name], [name])), ...SOME.map((name, i) => notesOf([name, SOME[(i + 5) % SOME.length]], [SOME[(i + 11) % SOME.length], name], [SOME[(i + 19) % SOME.length]]))];
    for (const notes of sets) {
      const { light, dark, accent } = scentColours(notes);
      const what = notes.top.map(({ name }) => name).join();
      for (const ground of light) expect(contrast(ground, QUIET.light), `${what} light`).toBeGreaterThanOrEqual(4.5);
      for (const ground of dark) expect(contrast(ground, QUIET.dark), `${what} dark`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(accent!.light, "#ffffff"), what).toBeGreaterThanOrEqual(6.95);
      expect(contrast(accent!.dark, "#070a12"), what).toBeGreaterThanOrEqual(9.4);
      expect(contrast(accent!.dark, accent!.onDark), what).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("follow the first note most, and keep his own accent without notes", () => {
    expect(blend(refs(["Lemon", "Oud"]))).not.toBe(blend(refs(["Oud", "Lemon"])));
    expect(scentColours(notesOf([])).accent).toBeNull();
    expect(scentStyle(notesOf([]))).not.toContain("--accent");
    expect(scentStyle(notesOf(["Rose"]))).toMatch(/^:root:root\{[-\w:;#(),]+\}$/);
  });
});

describe("the bottles", () => {
  /** Where a path starts, and how far right and down its own moves take it at most. */
  const numbers = (d: string) => (d.match(/-?\d*\.?\d+/g) ?? []).map(Number);

  it("stand on one line and stay in the box", () => {
    expect(Object.keys(SHAPES).sort()).toEqual([...SHAPE_NAMES].sort());
    for (const [name, shape] of Object.entries(SHAPES)) {
      const points = walk(shape.body);
      expect(Math.max(...points.map(([, y]) => y)), name).toBeCloseTo(142, 0);
      for (const d of [shape.body, ...shape.cap]) {
        for (const [x, y] of walk(d)) {
          expect(x, name).toBeGreaterThanOrEqual(0);
          expect(x, name).toBeLessThanOrEqual(100);
          expect(y, name).toBeGreaterThanOrEqual(0);
          expect(y, name).toBeLessThanOrEqual(143);
        }
      }
      const [x, y, width, height] = shape.label;
      expect(x + width / 2, name).toBe(50);
      expect(y, name).toBeGreaterThan(shape.top);
      expect(y + height, name).toBeLessThan(142);
      expect(shape.about, name).not.toBe("");
    }
    expect(Math.max(...walk(VIAL.body).map(([, y]) => y))).toBe(142);
  });

  it("may have stripes, in a colour and nothing else, kept to the chest on a torso", () => {
    const look = { glass: ["#c79a55", "#7a5222"], see: 0.1, liquid: "#b9832f", cap: ["#8a6428", "#f0d79a"], label: null };
    expect(perfumeLook.parse(look)).not.toHaveProperty("stripes");
    expect(perfumeLook.parse({ ...look, stripes: "#2a1712" }).stripes).toBe("#2a1712");
    expect(perfumeLook.safeParse({ ...look, stripes: "url(#x)" }).success).toBe(false);
    for (const [name, { top, stripes }] of Object.entries(SHAPES)) {
      if (!stripes) continue;
      expect(stripes[0], name).toBeGreaterThan(top);
      expect(stripes[1], name).toBeGreaterThan(stripes[0]);
      expect(stripes[1], name).toBeLessThan(142);
    }
  });

  /** The corners a path goes through, leaving out what only bends it. */
  function walk(d: string): [number, number][] {
    let [x, y] = [0, 0];
    const points: [number, number][] = [];
    const takes: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, a: 7, s: 4, z: 0 };
    for (const [, letter, rest] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
      const kind = letter.toLowerCase();
      // An arc's two flags may be written against the number after them.
      const values = kind === "a" ? rest.trim().split(/(?<=\d)(?=-)|[\s,]+/).map(Number) : numbers(rest);
      for (let i = 0; i + takes[kind] <= values.length && takes[kind] > 0; i += takes[kind]) {
        const step = values.slice(i, i + takes[kind]);
        const absolute = letter !== kind;
        if (kind === "h") x = absolute ? step[0] : x + step[0];
        else if (kind === "v") y = absolute ? step[0] : y + step[0];
        else {
          const [dx, dy] = step.slice(-2);
          [x, y] = absolute ? [dx, dy] : [x + dx, y + dy];
        }
        points.push([x, y]);
      }
    }
    return points;
  }

  it("of Essence Vault are the same two, with the original beside them", () => {
    const base = { number: "197", shape: null, look: null, notes: notesOf(["Bergamot"]), originalBottle: null };
    const look = perfumeLook.parse({ glass: ["#0c1c3f", "#8a5a58"], see: 0.1, liquid: "#26345c", cap: ["#070d1f", "#3a4c7c"], label: null });
    const original = { ...base, id: 1, house: "Dior", number: null, intense: false, shape: "column" as const, look };
    const version = { ...base, id: 2, house: "The Essence Vault", intense: true, originalId: 1 };
    expect(bottleOf(version)).toMatchObject({ shape: "sample", look: { label: { mark: "197", small: "INTENSE", double: true } } });
    expect(vaultLook(null, false).label).toMatchObject({ mark: null, fill: "#fbfbf9" });
    expect(besideOf(version, [original, version])).toMatchObject({ shape: "column", look });
    // Not on his shelves: as Claude described it, or in the notes' colours until then.
    expect(besideOf({ ...version, originalId: null, originalBottle: { shape: "orb", look } }, [version])).toMatchObject({ shape: "orb", look });
    expect(besideOf({ ...version, originalId: null }, [version])).toMatchObject({ look: null, notes: version.notes });
    expect(besideOf({ ...original, originalId: null }, [original])).toBeNull();
  });
});

describe("his taste", () => {
  const one = (id: number, rating: number | null, notes: NotesByPhase, extra: { shelf?: Shelf; house?: string; name?: string; originalId?: number } = {}) => ({ id, name: `P${id}`, house: "House", originalId: null, shelf: "tried" as Shelf, rating, notes, ...extra });
  const all = [
    one(1, 5, notesOf(["Sea Water"], ["Sage"], ["Incense", "Incense"])),
    one(2, 4.5, notesOf(["Sea Water"], ["Sage"], ["Incense"])),
    one(3, 2, notesOf(["Black Cherry"], ["Almond"], ["Saffron"])),
    one(4, 1.5, notesOf(["Sour Cherry"], ["Almond"], ["Saffron", "Oud"])),
  ];

  it("waits for five rated, and counts a note once a perfume and only from two", () => {
    expect(taste(all)).toBeNull();
    const more = [...all, one(5, 3, notesOf(["Mint"])), one(6, 1, notesOf(["Sea Water"]), { shelf: "try" })];
    expect(taste(more)!.highest[0]).toMatchObject({ average: 4.75, count: 2 });
    expect(taste(more)!.lowest.map(({ name }) => name).sort()).toEqual(["Almond", "Cherry", "Saffron"]);
    expect(noteScores(more).find(({ name }) => name === "Oud")).toBeUndefined();
    expect(noteScores(more, 1)).toHaveLength(3);
  });

  it("finds what is close, and leaves its own other versions out", () => {
    const version = one(9, null, notesOf(["Sea Water"], ["Sage"], ["Incense"]), { house: "The Essence Vault", originalId: 1 });
    expect(closest(all[0], [...all, version]).map(({ perfume, shared }) => [perfume.id, shared])).toEqual([[2, 3]]);
  });

  it("says what kind of smell it is and where it sits among the rest", () => {
    const fresh = character(one(1, null, notesOf(["Lemon", "Bergamot"], ["Mint"])), all);
    expect(fresh.families[0]).toMatchObject({ family: "citrus" });
    expect(fresh.scales).toEqual({ warm: 6, deep: 6 });
    expect(character(all[0], []).scales).toBeNull();
  });

  it("compares two versions by the notes as they are counted", () => {
    const { both, mine, other } = compareNotes(notesOf(["Bergamot", "Sichuan Pepper"]), notesOf(["Pepper"], [], ["Oud"]));
    expect([both, mine, other].map((list) => list.map(({ name }) => name))).toEqual([["Pepper"], ["Bergamot"], ["Oud"]]);
  });
});

describe("how well one fits his taste", () => {
  const judged = (id: number, rating: number | null, notes: NotesByPhase, extra: Partial<Judged> = {}): Judged => ({ id, title: `P${id}`, shelf: "tried", rating, buyAgain: null, notes, ...extra });
  const sea = notesOf(["Sea Water", "Bergamot"], ["Sage"], ["Incense"]);
  const syrup = notesOf(["Black Cherry"], ["Almond"], ["Saffron", "Praline"]);
  const all = [judged(1, 5, sea), judged(2, 4.5, sea), judged(3, 4, notesOf(["Bergamot"], ["Sage"], ["Cedar"])), judged(4, 1.5, syrup), judged(5, 2, syrup)];
  const percent = (notes: NotesByPhase, perfumes = all) => matchTaste(notes, perfumes)!.percent;

  it("says nothing before five are rated, or without notes", () => {
    expect(matchTaste(sea, all.slice(1))).toBeNull();
    expect(matchTaste(sea, [...all.slice(1), judged(6, 5, sea, { shelf: "try" })])).toBeNull();
    expect(matchTaste(notesOf([]), all)).toBeNull();
  });

  it("is high for what he loves and low for what he doesn't, with the notes that say so", () => {
    const good = matchTaste(sea, all)!;
    const bad = matchTaste(syrup, all)!;
    expect(good).toMatchObject({ verdict: "strong", unsure: false, known: 4, total: 4, cons: [] });
    expect(good.pros.map(({ name }) => name)).toContain("Incense");
    expect(good.closest[0]).toMatchObject({ id: 1, rating: 5, shared: 4 });
    expect(bad).toMatchObject({ verdict: "unlikely", pros: [] });
    expect(bad.cons.map(({ name }) => name)).toContain("Saffron");
  });

  it("follows the notes he likes or doesn't, and what he wouldn't buy again", () => {
    const some = notesOf(["Bergamot"], ["Rose"], ["Cedar"]);
    const said = (value: 1 | -1) => [...all, judged(7, null, { ...notesOf([]), heart: [{ name: "Rose", family: null, said: value }] })];
    expect(percent(some, said(1))).toBeGreaterThan(percent(some));
    expect(percent(some, said(-1))).toBeLessThan(percent(some));
    expect(percent(sea, all.map((one) => (one.id === 1 ? { ...one, buyAgain: false } : one)))).toBeLessThan(percent(sea));
  });

  it("calls itself a guess when most of it is new to him", () => {
    expect(matchTaste(notesOf(["Yuzu"], ["Peony", "Magnolia"], ["Papyrus"]), all)).toMatchObject({ unsure: true, known: 0, total: 4, pros: [], cons: [] });
  });
});

describe("in plain words", () => {
  it("says how it starts, turns and stays, when it suits, and what the odd words mean", () => {
    const words = inPlainWords(notesOf(["Bergamot"], ["Cinnamon", "Lavender"], ["Ambroxan", "Vanilla"]))!;
    expect(words.story).toBe("It starts fresh and zesty. Then it turns warm and spicy, with a few herbs. What stays on you is clean and soft, with some sweetness: a bit like fresh laundry on warm skin.");
    expect(words.meanings.map(({ note }) => note.name)).toEqual(["Bergamot", "Ambroxan"]);
  });

  it("knows a light one from a heavy one, and does with one phase", () => {
    expect(inPlainWords(notesOf(["Lemon"], ["Mint"], ["Musk"]))!.suits).toMatch(/^A light, fresh one/);
    expect(inPlainWords(notesOf(["Cinnamon"], ["Praline"], ["Amber", "Vanilla"]))!.suits).toMatch(/^A warm, heavy one/);
    expect(inPlainWords(notesOf([], [], ["Oud"]))!.story).toBe("What stays on you is dark and smoky: a bit like leather and a bonfire.");
    expect(inPlainWords(notesOf(["Lemon"], ["Bergamot", "Mint"]))!.story).toBe("It starts fresh and zesty. It stays zesty for a while, with a few herbs coming in.");
    expect(inPlainWords(notesOf([]))).toBeNull();
  });

  it("never speaks of hours, and says what a strength means", () => {
    for (const name of SOME) expect(JSON.stringify(inPlainWords(notesOf([name], [name], [name])))).not.toMatch(/hour/i);
    expect(["Extrait de parfum", "Parfum", "Eau de toilette", ""].map((strength) => strengthInWords(strength)?.split(":")[0].split(",")[0] ?? null)).toEqual(["the strongest kind", "very strong", "lighter", null]);
  });
});

describe("larp mode", () => {
  const look = perfumeLook.parse({ glass: ["#0c1c3f", "#8a5a58"], see: 0.1, liquid: "#26345c", cap: ["#070d1f", "#3a4c7c"], label: null });
  const base = { year: null, perfumer: "", number: null, intense: false, vault: false, originalId: null, originalBottle: null, shape: null, look: null, vaultFound: [], rating: 4 };
  const original = { ...base, id: 1, title: "Sauvage", name: "Sauvage", house: "Dior", strength: "Eau de parfum", year: 2018, shape: "column" as const, look, notes: notesOf(["Bergamot"]), vaultFound: [{ name: "Sauvage", number: "197", intense: true, strength: "Parfum", externalId: "x" }] };
  const copy = { ...base, id: 2, title: "Sauvage Intense, No. 197", name: "Sauvage", house: "The Essence Vault", strength: "Parfum", number: "197", intense: true, vault: true, originalId: 1, rating: 3.5, notes: notesOf(["Pepper"]) };

  it("shows a copy as the original on his shelves, with its own stars and notes", () => {
    const [first, second] = larp([original, copy]);
    expect(second).toMatchObject({ id: 2, title: "Sauvage", house: "Dior", strength: "Eau de parfum", year: 2018, shape: "column", look, vault: false, number: null, rating: 3.5, notes: copy.notes });
    expect(bottleOf(second).shape).toBe("column");
    expect(besideOf({ ...second, originalId: null }, [first, second])).toBeNull();
    expect(first).toMatchObject({ title: "Sauvage", vaultFound: [] });
    expect(JSON.stringify([first, second])).not.toMatch(/vault"?:true|Essence|197/);
  });

  it("says nothing of a copy under the stars or in Claude's advice, and leaves what counts alone", () => {
    const shown = larp([{ ...copy, goesBy: { counts: false, other: 1, cheap: false }, wearAdvice: "Your Essence Vault one, for lectures.", wearQuestion: { tick: "Uni", text: "This copy?" } }]);
    expect(shown[0]).toMatchObject({ goesBy: { counts: false, other: null }, wearAdvice: "", wearQuestion: null });
  });

  it("goes by what Claude found when the original isn't there, and by the name alone until then", () => {
    const alone = { ...copy, originalId: null };
    expect(larp([{ ...alone, originalBottle: { shape: "orb" as const, look, house: "Dior", strength: "Eau de parfum" } }])[0]).toMatchObject({ title: "Sauvage", house: "Dior", strength: "Eau de parfum", shape: "orb" });
    expect(larp([alone])[0]).toMatchObject({ title: "Sauvage", house: "", strength: "", look: null });
  });
});
