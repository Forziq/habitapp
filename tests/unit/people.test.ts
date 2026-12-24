import { describe, expect, it } from "vitest";
import { inDays, initials, isBirthday, nextBirthday } from "@/lib/people";
import { doerStem, editDistance, markWords, searchWords, typosAllowed, typoTrigrams } from "@/lib/words";

describe("birthdays", () => {
  it("can leave the year out", () => {
    expect(["2005-03-14", "03-14", "02-29", "2004-02-29"].map(isBirthday)).toEqual([true, true, true, true]);
    expect(["2005-02-29", "13-01", "3-14", "", "14 March"].map(isBirthday)).toEqual([false, false, false, false, false]);
  });

  it("come round again, today included, and over the new year", () => {
    expect(nextBirthday("2005-12-24", "2026-12-24")).toEqual({ date: "2026-12-24", daysLeft: 0, turns: 21 });
    expect(nextBirthday("2005-12-23", "2026-12-24")).toEqual({ date: "2027-12-23", daysLeft: 364, turns: 22 });
    expect(nextBirthday("01-02", "2026-12-30")).toEqual({ date: "2027-01-02", daysLeft: 3, turns: null });
  });

  it("on 29 February are on the 28th in years without one", () => {
    expect(nextBirthday("2004-02-29", "2027-02-25").date).toBe("2027-02-28");
    expect(nextBirthday("2004-02-29", "2028-02-25").date).toBe("2028-02-29");
    expect(nextBirthday("2004-02-29", "2027-03-01").date).toBe("2028-02-29");
  });

  it("say how far off they are", () => {
    expect([0, 1, 12].map(inDays)).toEqual(["today", "tomorrow", "in 12 days"]);
  });
});

it("takes initials from the first and last word", () => {
  expect(["Aoife", "Seán Ó Briain", "Mary-Kate O’Neill", "🙂", "dad"].map(initials)).toEqual(["A", "SB", "MO", "?", "D"]);
});

describe("reading a search", () => {
  it("drops small words unless there is nothing else", () => {
    expect(searchWords("Who's the one that trades GOLD, gold?")).toEqual(["one", "trades", "gold"]);
    expect(searchWords("who is she")).toEqual(["who", "is", "she"]);
    expect(searchWords("?!")).toEqual([]);
  });

  it("takes a doer back to what they do", () => {
    expect(["trader", "climbers", "runner", "swimmer", "actor", "her", "over", "gold"].map(doerStem)).toEqual(["trad", "climb", "run", "swim", null, null, null, null]);
  });

  it("counts wrong letters, a swap as one", () => {
    expect(editDistance("glod", "gold")).toBe(1);
    expect(editDistance("aiofe", "aoife")).toBe(1);
    expect(editDistance("trader", "trades")).toBe(1);
    expect(editDistance("", "abc")).toBe(3);
    expect(["xau", "gold", "climbing"].map(typosAllowed)).toEqual([0, 1, 2]);
    expect(typoTrigrams("glod")).toEqual(expect.arrayContaining(["glo", "lod", "gol", "old"]));
  });

  it("marks what was found, whatever its accents", () => {
    expect(markWords("Trades gold, Sean too", ["trades", "Seán"])).toEqual([
      { text: "Trades", found: true },
      { text: " gold, ", found: false },
      { text: "Sean", found: true },
      { text: " too", found: false },
    ]);
  });
});
