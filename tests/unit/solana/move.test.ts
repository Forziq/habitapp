import { describe, expect, it } from "vitest";
import { positionOfCapture, recapIsNewer } from "@/lib/extension/captures";
import { dailyComment, readBackup, ruleDescription, withWalletIds } from "@/lib/solana/backup";
import { compareTrades, readOldTrades } from "@/lib/solana/parity";
import { CLOSED, fakeBackup, fakeList, keyIn, OLD_WALLET_ID, OPEN } from "../../fake-journal";

const NEW_ID = "99999999-9999-4999-8999-999999999999";

describe("the old journal's backup", () => {
  it("is read whole, and a wrong file is named for what it is", () => {
    const { tables } = readBackup(JSON.stringify(fakeBackup()));
    expect(tables.monthly_reviews).toEqual([]);
    expect(tables.reflections[0].positionKey).toBe(keyIn(OLD_WALLET_ID, CLOSED));
    for (const file of ["", "hello", "[]", '{"a":1}']) expect(() => readBackup(file)).toThrow("isn't a backup");
    expect(() => readBackup('{"version":2}')).toThrow("version 2");
    const wrong = fakeBackup();
    wrong.tables.settings[0].dustPct = "a lot";
    expect(() => readBackup(JSON.stringify(wrong))).toThrow("tables.settings.0.dustPct");
  });

  it("takes another wallet id everywhere a key names it", () => {
    const backup = fakeBackup();
    backup.tables.corrections.push({ id: NEW_ID.replace(/9/g, "8").replace(/^8{8}/, "77777777"), walletId: OLD_WALLET_ID, type: "MERGE", payload: { keep: keyIn(OLD_WALLET_ID, CLOSED), absorb: keyIn(OLD_WALLET_ID, OPEN) }, note: null, createdAt: backup.createdAt, event: null });
    const text = JSON.stringify(withWalletIds(readBackup(JSON.stringify(backup)), new Map([[OLD_WALLET_ID, NEW_ID]])));
    expect(text).not.toContain(OLD_WALLET_ID);
    expect(text).toContain(keyIn(NEW_ID, OPEN));
  });

  it("puts a day's answers under their questions, and a rule's limit in words", () => {
    const { daily_reviews, rules } = readBackup(JSON.stringify(fakeBackup())).tables;
    expect(dailyComment(daily_reviews[0])).toBe("Quiet day.\nWent well: Two trades only\nAvoid: Late nights\nExecution B, discipline 4 of 5, followed the plan: partly");
    expect(ruleDescription(rules[0])).toBe("Stop when tired.\nAt most 10 trades in a session.");
    expect(ruleDescription({ ...rules[0], description: null, autoType: null, threshold: null })).toBeNull();
  });
});

describe("the list of trades", () => {
  const [closed, open] = readOldTrades(fakeList());

  it("finds a trade by its token and first fill", () => {
    expect(closed).toEqual({ ref: `${CLOSED.mint}:${CLOSED.buy}`, token: "GIGACAT", openedAt: "2026-01-05T10:40:00.000Z", outcome: "win", net: "0.007907502", eur: "1.19" });
    expect(open).toMatchObject({ token: "+UP", outcome: null, net: null, eur: null });
    expect(() => readOldTrades("Date,Amount\n1,2")).toThrow("isn't the old journal's list");
  });

  it("matches when nothing differs, however a number is written", () => {
    const { old, differences } = compareTrades([closed, open], [{ ...closed, net: "0.0079075020" }, open]);
    expect(differences).toEqual([]);
    expect(old).toEqual({ trades: 2, open: 1, wins: 1, losses: 0, net: "0.007907502", eur: "1.19", winRate: "100.0" });
  });

  it("names each trade that differs, once", () => {
    const only = { ...open, ref: "x:y", token: "NEW", openedAt: "2026-01-06T10:00:00.000Z" };
    const what = (list: (typeof closed)[]) => compareTrades([closed, open], list).differences.map((one) => [one.token, one.what]);
    expect(what([{ ...closed, net: "0.0079", eur: "1.18" }, only])).toEqual([["+UP", "Only in the old journal"], ["GIGACAT", "0.007907502 SOL there, 0.0079 SOL here"], ["NEW", "Only here"]]);
    expect(what([{ ...closed, eur: null }, open])).toEqual([["GIGACAT", "1.19 euro there, nothing here"]]);
    expect(what([{ ...closed, outcome: "breakeven" }, open])).toEqual([["GIGACAT", "win there, breakeven here"]]);
  });
});

describe("a capture", () => {
  const at = (seconds: number) => new Date(Date.UTC(2026, 0, 5, 10) + seconds * 1000);

  it("belongs to the nearest buy from 30 seconds before the click to 5 minutes after", () => {
    const pick = (...buys: [string, number][]) => positionOfCapture(at(0), buys.map(([positionKey, seconds]) => ({ positionKey, buys: [at(seconds)] })));
    expect(pick(["a", 20], ["b", 4])).toBe("b");
    expect(pick(["a", -30])).toBe("a");
    expect(pick(["a", 300])).toBe("a");
    expect(pick(["a", -31], ["b", 301])).toBeNull();
    expect(pick(["a", 5], ["b", -5])).toBe("b");
    expect(pick(["b", 5], ["a", 5])).toBe("a");
  });

  it("takes a better recap and never a worse one", () => {
    expect(recapIsNewer(null, { sizeSol: 1 })).toBe(true);
    expect(recapIsNewer(null, { sizeSol: null, warningsAtBuy: [] })).toBe(false);
    expect(recapIsNewer({ sizeSol: 1, heldMs: 5 }, { closedAt: "2026-01-05T10:00:00Z" })).toBe(true);
    expect(recapIsNewer({ closedAt: "2026-01-05T10:00:00Z" }, { sizeSol: 1, heldMs: 5 })).toBe(false);
    expect(recapIsNewer({ sizeSol: 1 }, { sizeSol: 2 })).toBe(false);
  });
});
