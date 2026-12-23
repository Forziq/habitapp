import { describe, expect, it } from "vitest";
import { propDay, propStatus, roomToday, type PropRules } from "@/lib/prop-firm";

const rules: PropRules = { sizeMinor: 50_000_00, targetMinor: 3_000_00, dailyLossMinor: 1_000_00, drawdownMinor: 2_000_00, drawdownKind: "end_of_day", floorStopsMinor: 50_000_00, consistencyPercent: null };
const [mon, tue, wed] = ["2026-12-21", "2026-12-22", "2026-12-23"];
const trade = (day: string, dollars: number) => ({ day, net: dollars * 100 });

describe("the firm's day", () => {
  it("starts in the evening before, in Dublin", () => {
    expect(propDay(new Date("2026-12-22T22:59:00Z"), "23:00")).toBe("2026-12-22");
    expect(propDay(new Date("2026-12-22T23:00:00Z"), "23:00")).toBe("2026-12-23");
    // In summer Dublin is an hour ahead of UTC.
    expect(propDay(new Date("2026-07-01T22:00:00Z"), "23:00")).toBe("2026-07-02");
  });
  it("or at midnight, or in the morning", () => {
    expect(propDay(new Date("2026-12-22T00:00:00Z"), "00:00")).toBe("2026-12-22");
    expect(propDay(new Date("2026-12-22T03:59:00Z"), "04:00")).toBe("2026-12-21");
  });
});

describe("propStatus", () => {
  it("starts at the account's size with every limit whole", () => {
    expect(propStatus(rules, [], wed)).toMatchObject({
      balance: 50_000_00, profit: 0, today: 0, daysTraded: 0, broken: null, reached: false,
      target: { goal: 3_000_00, left: 3_000_00, part: 0 }, daily: { limit: 1_000_00, left: 1_000_00 }, drawdown: { floor: 48_000_00, left: 2_000_00 },
    });
  });

  it("takes only today's trades off the daily limit, and gives a gain back to it", () => {
    const status = propStatus(rules, [trade(tue, -600), trade(wed, 200), trade(wed, -500)], wed);
    expect(status).toMatchObject({ today: -300_00, daily: { left: 700_00 }, daysTraded: 2 });
    expect(propStatus(rules, [trade(wed, 250)], wed).daily!.left).toBe(1_250_00);
  });

  it("end of day: the floor moves only once the day is over", () => {
    expect(propStatus(rules, [trade(tue, 900)], tue).drawdown).toEqual({ floor: 48_000_00, left: 2_900_00 });
    expect(propStatus(rules, [trade(tue, 900)], wed).drawdown).toEqual({ floor: 48_900_00, left: 2_000_00 });
    // It follows the best close, not the day's peak, and never comes down.
    expect(propStatus(rules, [trade(mon, 900), trade(mon, -400), trade(tue, -300)], wed).drawdown.floor).toBe(48_500_00);
  });

  it("intraday: the floor moves with every trade", () => {
    expect(propStatus({ ...rules, drawdownKind: "intraday" }, [trade(wed, 900), trade(wed, -400)], wed).drawdown).toEqual({ floor: 48_900_00, left: 1_600_00 });
  });

  it("a trailing floor stops where the firm says, and a fixed one never moves", () => {
    expect(propStatus(rules, [trade(tue, 2_800)], wed).drawdown.floor).toBe(50_000_00);
    expect(propStatus({ ...rules, floorStopsMinor: null }, [trade(tue, 2_800)], wed).drawdown.floor).toBe(50_800_00);
    expect(propStatus({ ...rules, drawdownKind: "static" }, [trade(tue, 2_800)], wed).drawdown.floor).toBe(48_000_00);
  });

  it("remembers the first broken rule, also after the account recovers", () => {
    const daily = propStatus(rules, [trade(mon, -1_000), trade(tue, 5_000)], wed);
    expect(daily).toMatchObject({ broken: { rule: "daily_loss", day: mon }, reached: false });
    expect(propStatus(rules, [trade(mon, -900), trade(tue, -900), trade(wed, -200)], wed)).toMatchObject({ broken: { rule: "drawdown", day: wed }, drawdown: { left: 0 } });
    expect(propStatus(rules, [trade(wed, -1_500)], wed).daily!.left).toBe(0);
  });

  it("consistency: a best day that's too big holds the target back until the profit has grown", () => {
    const strict = { ...rules, consistencyPercent: 50 };
    expect(propStatus(strict, [trade(mon, 2_000), trade(tue, 1_000)], wed)).toMatchObject({
      reached: false, target: { left: 0, part: 1 }, consistency: { best: { day: mon, net: 2_000_00 }, share: 66.7, kept: false, profitNeeded: 4_000_00 },
    });
    expect(propStatus(strict, [trade(mon, 2_000), trade(tue, 2_000)], wed)).toMatchObject({ reached: true, consistency: { share: 50, kept: true } });
    expect(propStatus(strict, [trade(mon, -100)], wed).consistency).toMatchObject({ best: null, share: null, profitNeeded: null });
  });

  it("does without a target or a daily limit", () => {
    const funded = propStatus({ ...rules, targetMinor: null, dailyLossMinor: null }, [trade(wed, -1_500)], wed);
    expect(funded).toMatchObject({ target: null, daily: null, broken: null, reached: false });
    expect(roomToday(funded)).toEqual({ left: 500_00, rule: "drawdown" });
  });

  it("the room today is what the closer rule leaves", () => {
    expect(roomToday(propStatus(rules, [], wed))).toEqual({ left: 1_000_00, rule: "daily_loss" });
    expect(roomToday(propStatus(rules, [trade(mon, -900), trade(tue, -800)], wed))).toEqual({ left: 300_00, rule: "drawdown" });
  });
});
