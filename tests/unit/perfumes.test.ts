import { describe, expect, it } from "vitest";
import { pressStar, starFill } from "@/lib/media";
import { isKin, isVault, nameKey, nextSaid, perfumeLook, perfumeTitle, suitsWhen, whenWords } from "@/lib/perfumes";

describe("a season and a time of day", () => {
  it("fit by his taps: only a season is for all day, only a time for all year", () => {
    const fits = (...ticks: string[]) => [suitsWhen(ticks, "Winter", null), suitsWhen(ticks, null, "Evening"), suitsWhen(ticks, "Winter", "Evening")];
    expect(fits("Winter", "Evening")).toEqual([true, true, true]);
    expect(fits("Winter")).toEqual([true, true, true]);
    expect(fits("Evening", "Gym")).toEqual([true, true, true]);
    expect(fits("Winter", "Day")).toEqual([true, false, false]);
    expect(fits("Summer", "Evening")).toEqual([false, true, false]);
    // Nobody has said when: only there when nothing is asked.
    expect(fits("Date")).toEqual([false, false, false]);
    expect(suitsWhen([], null, null)).toBe(true);
    expect([whenWords("Winter", "Evening"), whenWords("Summer", null), whenWords(null, "Day")]).toEqual(["winter evenings", "summer", "days"]);
  });
});

describe("half stars", () => {
  it("go whole, half, none", () => {
    expect(pressStar(null, 4)).toBe(4);
    expect(pressStar(4, 4)).toBe(3.5);
    expect(pressStar(3.5, 4)).toBeNull();
    expect(pressStar(3.5, 2)).toBe(2);
    expect(pressStar(1, 1)).toBe(0.5);
    expect([1, 2, 3, 4, 5].map((star) => starFill(3.5, star))).toEqual([1, 1, 1, 0.5, 0]);
  });
});

describe("a perfume's name", () => {
  it("says its line and number", () => {
    expect(perfumeTitle({ name: "Sauvage", intense: true, number: "197" })).toBe("Sauvage Intense, No. 197");
    expect(perfumeTitle({ name: "Sauvage", intense: false, number: null })).toBe("Sauvage");
  });

  it("is the same with other accents, capitals and marks", () => {
    expect(nameKey("Acqua di Giò")).toBe(nameKey("ACQUA DI GIO"));
    expect(nameKey("J'adore")).toBe(nameKey("J’Adore"));
    expect(nameKey("Baracatt Rouge 540")).toBe(nameKey("Baccarat Rouge 540"));
    expect(nameKey("Aventus")).not.toBe(nameKey("Aventus for Her"));
  });
});

describe("Essence Vault's versions", () => {
  const one = (id: number | null, name: string, house: string, originalId: number | null = null) => ({ id, name, house, originalId });

  it("belong with the original and with each other", () => {
    expect(isVault("The Essence Vault")).toBe(true);
    expect(isVault("Essence")).toBe(false);
    const original = one(1, "Aventus", "Creed");
    expect(isKin(original, one(2, "Aventus", "The Essence Vault"))).toBe(true);
    expect(isKin(one(3, "Aventus", "The Essence Vault"), one(2, "Aventus", "The Essence Vault"))).toBe(true);
    expect(isKin(original, one(4, "Madam", "The Essence Vault", 1))).toBe(true);
    expect(isKin(original, one(5, "Aventus for Her", "The Essence Vault"))).toBe(false);
  });

  it("two strengths of one original don't", () => {
    expect(isKin(one(1, "Sauvage", "Dior"), one(2, "Sauvage", "Dior"))).toBe(false);
  });
});

it("a note goes from no opinion to liked, not for him and back", () => {
  expect([0, 1, -1].map((said) => nextSaid(said as 0 | 1 | -1))).toEqual([1, -1, 0]);
});

describe("a look", () => {
  const look = { glass: ["#0c1c3f", "#8a5a58"], see: 0.1, liquid: "#26345c", cap: ["#070d1f", "#3a4c7c"], label: { fill: null, ink: "#dfe6f5" } };

  it("fills in what is usual", () => {
    expect(perfumeLook.parse(look)).toMatchObject({ cut: null, label: { frame: false, band: false, mark: null } });
  });

  it("takes colours and digits only", () => {
    for (const bad of [{ liquid: "red" }, { liquid: 'url("x")' }, { glass: ["#fff", "#000"] }, { see: 2 }, { label: { ...look.label, mark: "<b>" } }, { label: { ...look.label, ink: "#dfe6f5;x" } }, { extra: 1 }]) {
      expect(perfumeLook.safeParse({ ...look, ...bad }).success).toBe(false);
    }
  });
});
