import { describe, expect, it } from "vitest";
import { breakdownColumns, clockChart, dayThread, fewNote, fillsThread, fitsColumns, hourGroups, isUnmarked, ladder, plainGroups, priceLevels, rBars, shortHold, shortInstrument, spread, stepLine, stepPair, threadOpening, tradeThread, weekdayGroups, type ClockTrade, type DayTrade, type ThreadPoint } from "@/lib/trade-charts";
import type { StatGroup } from "@/lib/trading";

// Winter: Dublin is on UTC.
const at = (time: string) => Date.parse(`2026-12-18T${time}:00Z`);
let id = 0;
const trade = (entry: string | null, exit: string | null, r: number | null, over: Partial<ClockTrade> = {}): ClockTrade => ({
  id: ++id,
  name: "MES",
  entry: entry === null ? null : at(entry),
  exit: exit === null ? null : at(exit),
  open: false,
  r,
  amount: "+$42.10",
  outcome: r === null ? "win" : r > 0 ? "win" : r < 0 ? "loss" : "breakeven",
  ...over,
});
const news = [
  { title: "Retail sales", at: at("13:30"), impact: "high" as const },
  { title: "Consumer sentiment", at: at("15:00"), impact: "medium" as const },
  { title: "Fed member speaks", at: at("16:30"), impact: "medium" as const },
];
const clock = (trades: ClockTrade[], over: Partial<Parameters<typeof clockChart>[0]> = {}) => clockChart({ trades, news, maxTrades: null, now: at("15:20"), width: 362, height: 188, ...over });
const HOUR = 3_600_000;

describe("today by the clock", () => {
  it("runs from the first trade or event to the next event ahead", () => {
    const chart = clock([trade("13:38", "14:12", -0.6, { name: "EURUSD" }), trade("14:41", "15:06", 1.9)], { maxTrades: 3 });
    expect([chart.from, chart.to]).toEqual([at("13:20"), at("16:40")]);
    expect(chart.hours.map((hour) => hour.text)).toEqual(["14:00", "15:00", "16:00"]);
    expect(chart.left).toMatchObject({ count: 1 });
    expect(chart.over).toBe(0);
    const [lost, won] = chart.bars;
    expect(lost.y).toBeCloseTo(chart.zero);
    expect(won.y + won.height).toBeCloseTo(chart.zero);
    expect(won.height / lost.height).toBeCloseTo(1.9 / 0.6);
    expect(chart.now).toBeGreaterThan(won.x + won.width);
  });

  it("is two hours at least, at any time of day, and isn't stretched by news from the night", () => {
    const early = clock([trade("08:12", "08:50", 1.3)], { now: at("09:10"), news: [{ title: "PMI", at: at("09:30"), impact: "high" }, { title: "Overnight", at: at("00:30"), impact: "high" }] });
    expect(early.from).toBe(at("08:02"));
    expect(early.to - early.from).toBeGreaterThanOrEqual(2 * HOUR);
    expect(early.news).toHaveLength(1);
    const empty = clock([], { now: at("13:10"), maxTrades: 2, news: [] });
    expect(empty.to - empty.from).toBe(2 * HOUR);
    expect(empty.left!.count).toBe(2);
    expect(empty.left!.x + empty.left!.width).toBeLessThanOrEqual(362);
  });

  it("keeps trades of 9 and 13 minutes wide enough to see and apart", () => {
    const { bars } = clock([trade("14:40", "14:49", 1.2), trade("14:51", "15:04", -0.7)]);
    expect(bars.map((bar) => bar.width >= 14)).toEqual([true, true]);
    expect(bars[1].x).toBeGreaterThan(bars[0].x + bars[0].width);
  });

  it("never lets bars touch, however many, and all of them end before now", () => {
    const many = Array.from({ length: 24 }, (_, i) => trade(`14:${String(i * 2).padStart(2, "0")}`, `14:${String(i * 2 + 1).padStart(2, "0")}`, i % 2 ? 1 : -1));
    const { bars, now } = clock(many);
    bars.slice(1).forEach((bar, i) => expect(bar.x).toBeGreaterThan(bars[i].x + bars[i].width));
    expect(bars.at(-1)!.x + bars.at(-1)!.width).toBeLessThanOrEqual(now!);
    expect(bars[0].x).toBeGreaterThanOrEqual(0);
  });

  it("steps a label aside when it would sit on another", () => {
    const { bars } = clock([trade("14:33", "14:41", 1), trade("14:42", "14:52", 1.05)]);
    expect(Math.abs(bars[0].label.y - bars[1].label.y)).toBeGreaterThanOrEqual(12);
  });

  it("shortens pairs from four trades on", () => {
    const three = [trade("13:41", "13:50", -0.8, { name: "EURUSD" }), trade("14:33", "14:41", 1), trade("15:00", "15:05", 1, { name: "GBPJPY" })];
    expect(clock(three).bars[2].label.text).toBe("GBPJPY");
    expect(clock([...three, trade("15:10", "15:12", 1)]).bars.map((bar) => bar.label.text)).toEqual(["EU", "MES", "GJ", "MES"]);
    expect([shortInstrument("NQ 03-27"), shortInstrument("XAUUSD")]).toEqual(["NQ", "XU"]);
  });

  it("marks each trade past the maximum", () => {
    const chart = clock([trade("14:41", "14:50", 1.2), trade("15:01", "15:09", -0.7)], { maxTrades: 1 });
    expect(chart).toMatchObject({ over: 1, left: null });
    expect(chart.bars.map((bar) => bar.over)).toEqual([false, true]);
  });

  it("draws an open trade up to now, one without a stop as a diamond with its amount, and only counts one without a time", () => {
    const chart = clock([trade("14:05", "14:50", null, { name: "GBPJPY" }), trade("15:02", null, null, { open: true, outcome: null }), trade(null, null, 2)], { maxTrades: 5 });
    expect(chart.bars.map((bar) => [bar.shape, bar.label.text])).toEqual([["diamond", "GBPJPY +$42.10"], ["open", "MES open"]]);
    expect(chart.bars[1].x + chart.bars[1].width).toBeCloseTo(chart.now!, 0);
    expect(chart).toMatchObject({ untimed: 1, left: { count: 2 } });
  });

  it("has no now line and nothing left on a past day", () => {
    const chart = clock([trade("14:41", "15:06", 1.9)], { now: null, maxTrades: 3 });
    expect(chart).toMatchObject({ now: null, left: null });
    expect(chart.to - chart.from).toBe(2 * HOUR);
  });

  it("makes room for a result far past three R", () => {
    const { bars, floor, levels } = clock([trade("14:00", "14:30", 9), trade("14:40", "15:00", -4)]);
    expect(bars[0].y).toBeGreaterThan(0);
    expect(bars[1].y + bars[1].height).toBeLessThan(floor);
    expect(levels.length).toBeLessThanOrEqual(8);
  });

  it("puts events that come out together under one mark, the strongest", () => {
    const { news: marks } = clock([], { now: at("13:10"), news: [{ title: "Claims", at: at("13:30"), impact: "low" }, { title: "Retail sales", at: at("13:30"), impact: "high" }] });
    expect(marks).toHaveLength(1);
    expect(marks[0]).toMatchObject({ impact: "high", label: { anchor: "start" } });
  });

  it("leaves the next event's name out where it would run under the now line", () => {
    const long = [{ title: "Core PCE Price Index m/m", at: at("16:30"), impact: "high" as const }];
    expect(clock([], { news: long }).news[0].label).toBeNull();
    expect(clock([], { news: long, width: 760 }).news[0].label).not.toBeNull();
  });

  it("shrinks things only when there is no room for them", () => {
    expect(spread([{ x: 10, width: 14 }, { x: 12, width: 14 }], 4, 0, 100)).toEqual([{ x: 10, width: 14 }, { x: 28, width: 14 }]);
    const tight = spread(Array.from({ length: 10 }, () => ({ x: 0, width: 14 })), 4, 0, 88);
    expect(tight[0].width).toBeLessThan(8);
    expect(tight[9].x + tight[9].width).toBeLessThanOrEqual(88.001);
  });
});

const points = (count: number): ThreadPoint[] => {
  let total = 0;
  return Array.from({ length: count }, (_, i) => {
    const net = i % 5 === 4 ? 0 : i % 2 ? -0.05 : 0.08;
    total += net;
    return { net, total, outcome: net > 0 ? "win" : net < 0 ? "loss" : "breakeven", solIn: 0.05 + (i % 4) / 10, name: `T${i}`, tradeId: i };
  });
};

describe("the trade thread", () => {
  it("has a bead for each trade, of four kinds", () => {
    const thread = tradeThread({ points: points(66), open: 4, width: 362, height: 172 });
    expect(thread).toMatchObject({ each: 1, tail: { more: 0 } });
    expect(thread.beads).toHaveLength(66);
    expect(new Set([...thread.beads, ...thread.tail!.beads].map((bead) => bead.kind))).toEqual(new Set(["won", "lost", "even", "open"]));
    const all = [...thread.beads, ...thread.tail!.beads];
    expect(Math.max(...all.map((bead) => bead.x + bead.r))).toBeLessThan(362 - 48);
  });

  it("shares beads when they'd be under 3 px apart, and says how many", () => {
    const thread = tradeThread({ points: points(204), open: 12, width: 398, height: 186 });
    expect(thread.each).toBe(5);
    expect(thread.beads).toHaveLength(41);
    expect(thread.beads.at(-1)).toMatchObject({ from: 200, to: 203 });
    expect(thread.tail).toMatchObject({ more: 8 });
    expect(thread.tail!.beads).toHaveLength(4);
    expect(tradeThread({ points: points(204), open: 0, width: 1110, height: 420 }).each).toBe(1);
  });

  it("makes a bead bigger the more SOL went in", () => {
    const [small, , , big] = tradeThread({ points: points(5), open: 0, width: 362, height: 172 }).beads;
    expect(big.r).toBeGreaterThan(small.r);
  });

  it("stands on one trade, on none, and on a total that never moved", () => {
    expect(tradeThread({ points: points(1), open: 0, width: 362, height: 172 }).beads).toHaveLength(1);
    expect(tradeThread({ points: [], open: 2, width: 362, height: 172 }).tail!.beads).toHaveLength(2);
    const flat = tradeThread({ points: [{ net: 0, total: 0, outcome: "breakeven", solIn: null, name: "T", tradeId: 1 }], open: 0, width: 362, height: 172 });
    expect(flat.beads[0].y).toBe(140);
    expect(flat.path).not.toContain("NaN");
  });

  it("opens a beat a bead, faster when there are many, with the line at each bead in time", () => {
    const opening = (count: number, open = 0) => threadOpening(tradeThread({ points: points(count), open, width: 1094, height: 350 }));
    expect(opening(5).step).toBe(120);
    expect(opening(95, 1).step).toBe(35);
    expect(opening(300).step * 300).toBeLessThan(3700);

    const parts = opening(95).pace.match(/[\d.]+/g)!.map(Number);
    expect(parts).toHaveLength(96);
    expect(parts).toEqual([...parts].sort((a, b) => a - b));
    expect([parts[0], parts.at(-1)]).toEqual([0, 1]);
    expect(opening(0, 2).pace).toBe("linear");
  });
});

const held = (count: number, over: Partial<DayTrade> = {}): DayTrade[] => Array.from({ length: count }, (_, i) => ({ id: i, name: `T${i}`, outcome: i % 2 ? "loss" : "win", open: false, solIn: 0.1, holdSeconds: 42 * (i + 1), ...over }));

describe("today's thread", () => {
  it("has dashed beads for what is left up to the maximum, and none without one", () => {
    expect(dayThread({ trades: held(7), maxTrades: 10, width: 282 })).toMatchObject({ over: 0, limit: null, left: { length: 3 } });
    const none = dayThread({ trades: held(4), maxTrades: null, width: 282 });
    expect(none.left).toHaveLength(0);
    expect(none.beads.map((bead) => bead.x)).toEqual([16, 56, 96, 136]);
    expect(none.rest).toBe("");
  });

  it("says where the maximum was passed", () => {
    const { over, limit, beads } = dayThread({ trades: held(12), maxTrades: 10, width: 282 });
    expect(over).toBe(2);
    expect(limit!.from).toBeGreaterThan(beads[9].x);
    expect(limit!.from).toBeLessThan(beads[10].x);
    expect(limit!.to).toBeLessThanOrEqual(282);
    expect(dayThread({ trades: held(2), maxTrades: 1, width: 282 }).over).toBe(1);
  });

  it("puts the times in two rows when they'd touch, and leaves them out when even that is too tight", () => {
    expect(new Set(dayThread({ trades: held(12), maxTrades: 10, width: 282 }).beads.map((bead) => bead.heldY)).size).toBe(2);
    expect(dayThread({ trades: held(40), maxTrades: null, width: 282 }).crowded).toBe(true);
  });

  it("draws a day without trades, and trades still open", () => {
    const empty = dayThread({ trades: [], maxTrades: 10, width: 282 });
    expect(empty).toMatchObject({ path: "", beads: [], left: { length: 10 } });
    expect(empty.rest).not.toBe("");
    expect(dayThread({ trades: held(1, { open: true, outcome: null }), maxTrades: null, width: 282 }).beads[0]).toMatchObject({ kind: "open", held: "open" });
  });

  it("says how long in a few letters", () => {
    expect([42, 180, 3599, 7300, 200_000, null].map(shortHold)).toEqual(["42s", "3m", "1h", "2h", "2d", "–"]);
  });
});

const group = (key: string, trades: number, net: number, wins = Math.ceil(trades / 2)): StatGroup => ({
  key, label: key, trades, net, wins, losses: trades - wins, breakevens: 0, winRate: wins / trades, totalR: null, expectancy: 0, avgWin: 0, avgLoss: 0, profitFactor: 1, avgR: null, rTrades: 0, pips: null, enough: trades >= 10,
});

describe("breakdowns", () => {
  it("leaves the weekend out where the market is closed, unless there was a trade on it", () => {
    const short = (groups: StatGroup[]) => weekdayGroups(groups, false).map((day) => day.short);
    expect(short([group("1", 11, 500)])).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri"]);
    expect(short([group("6", 1, 20)])).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sun"]);
  });

  it("always has seven days where it never closes", () => {
    const days = weekdayGroups([group("1", 11, 500), group("4", 2, -20)], true);
    expect(days.map((day) => day.short)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    expect(days[1]).toMatchObject({ trades: 11, net: 500, enough: true });
    expect(days[0]).toMatchObject({ trades: 0, winRate: null });
  });

  it("keeps up to six hours and turns more into six blocks of four", () => {
    expect(hourGroups([group("09", 1, -29), group("14", 8, 471)]).map((one) => one.short)).toEqual(["09", "14"]);
    const hours = Array.from({ length: 18 }, (_, i) => group(String(i + 6).padStart(2, "0"), 6, i % 2 ? 10 : -4, 3));
    const blocks = hourGroups(hours);
    expect(blocks.map((one) => one.label)).toEqual(["00–04", "04–08", "08–12", "12–16", "16–20", "20–24"]);
    expect(blocks.map((one) => one.trades)).toEqual([0, 12, 24, 24, 24, 24]);
    expect(blocks[1]).toMatchObject({ winRate: 0.5, enough: true });
  });

  it("says when groups are too small to judge", () => {
    expect(fewNote(plainGroups([group("a", 12, 1), group("b", 30, 1)]))).toBeNull();
    expect(fewNote(plainGroups([group("a", 12, 1), group("b", 3, 1)]))).toBe("some");
    expect(fewNote(weekdayGroups([group("1", 9, 1)], true))).toBe("all");
  });

  it("knows when nothing was ever marked", () => {
    expect(isUnmarked([group("", 108, 5)])).toBe(true);
    expect(isUnmarked([group("", 5, 5), group("Fresh launch", 2, 1)])).toBe(false);
    expect(isUnmarked([])).toBe(true);
  });

  it("puts gains above the zero line and losses under it, each with its figure outside", () => {
    const { zero, columns } = breakdownColumns({ groups: plainGroups([group("a", 12, 300), group("b", 14, -100)]), width: 322, height: 172, shape: "bars" });
    expect(columns[0].y).toBeLessThan(zero);
    expect(columns[0].labelY).toBeLessThan(columns[0].y);
    expect(columns[1].labelY).toBeGreaterThan(columns[1].y);
    expect((zero - columns[0].y) / (columns[1].y - zero)).toBeCloseTo(3);
    const flat = breakdownColumns({ groups: plainGroups([group("a", 1, 0)]), width: 322, height: 172, shape: "stems" });
    expect(Number.isFinite(flat.zero + flat.columns[0].y)).toBe(true);
  });

  it("turns names that don't fit under a column into rows", () => {
    expect(fitsColumns(weekdayGroups([], true), 322)).toBe(true);
    expect(fitsColumns(plainGroups([group("Opening pullback", 7, 1), group("Range break", 5, 1), group("Level retest", 4, 1)]), 322)).toBe(false);
  });
});

describe("the net and every trade in R", () => {
  it("moves the level at each trade", () => {
    const { path, end, ticks } = stepLine({ totals: [100, 50, 300], width: 362, height: 108 });
    expect(path.match(/H/g)).toHaveLength(3);
    expect(end).toEqual({ x: 296, y: 22 });
    expect(ticks[0]).toEqual({ value: 0, y: 82 });
    expect(stepLine({ totals: [-20, -80], width: 362, height: 108 }).ticks.map((tick) => tick.value)).toContain(-50);
  });

  it("counts the losses that ran past their stop", () => {
    const { bars, past, zero, stop } = rBars({ results: [1.6, -1, -1.4, 0], width: 362, height: 158 });
    expect(past).toBe(1);
    expect(bars.map((bar) => bar.past)).toEqual([false, false, true, false]);
    expect(bars[1].y + bars[1].height).toBeCloseTo(stop);
    expect(bars[0].y + bars[0].height).toBeCloseTo(zero);
    expect(bars.every((bar) => bar.x + bar.width < 362 - 40)).toBe(true);
  });
});

describe("one trade", () => {
  const prices = (entry: string | null, stop: string | null, target: string | null) => ({ entry, stop, target });

  it("puts profit up on a short too, planned and real on the same prices", () => {
    const chart = priceLevels({ direction: "short", trade: prices("1.17420", "1.17540", "1.17180"), plan: null, exit: "1.17332", height: 220 })!;
    expect(chart.lines.map((line) => line.name)).toEqual(["Target", "Exit", "Entry", "Stop"]);
    expect(chart.planned).toMatchObject({ rr: 2 });
    expect(chart.planned!.target).toBeLessThan(chart.planned!.entry);
    expect(chart.planned!.stop).toBeGreaterThan(chart.planned!.entry);
    expect(chart.real!.won).toBe(true);
    expect(chart.real!.bottom).toBeCloseTo(chart.planned!.entry);
    chart.lines.slice(1).forEach((line, i) => expect(line.labelY - chart.lines[i].labelY).toBeGreaterThanOrEqual(13));
  });

  it("keeps the plan's own prices apart from the trade's", () => {
    const chart = priceLevels({ direction: "long", trade: prices("6012.25", "6007", null), plan: prices("6012", "6007", "6030"), exit: "6004", height: 220 })!;
    expect(chart.real).toMatchObject({ won: false });
    expect(chart.lines.map((line) => line.name)).toEqual(["Target", "Entry", "Stop", "Exit"]);
    expect(chart.planned!.entry).not.toBe(chart.real!.top);
  });

  it("has nothing to draw without a second price, a direction or an entry", () => {
    expect(priceLevels({ direction: "long", trade: prices("100", null, null), plan: null, exit: null, height: 220 })).toBeNull();
    expect(priceLevels({ direction: null, trade: prices("100", "90", null), plan: null, exit: null, height: 220 })).toBeNull();
    expect(priceLevels({ direction: "long", trade: prices(null, "90", "120"), plan: null, exit: null, height: 220 })).toBeNull();
    expect(priceLevels({ direction: "long", trade: prices("100", "90", null), plan: null, exit: null, height: 220 })).toMatchObject({ real: null, planned: { target: null, rr: null } });
  });

  it("hangs buys under the thread and stands sells on it, never on top of each other", () => {
    const chart = fillsThread({ fills: [{ at: 0, kind: "buy", sol: 0.2 }, { at: 65_000, kind: "sell", sol: 0.155 }, { at: 66_000, kind: "sell", sol: 0.126 }], open: false, width: 362, height: 210 });
    const [buy, first, second] = chart.marks;
    expect(buy.y).toBeGreaterThan(chart.line);
    expect(first.y).toBeLessThan(chart.line);
    expect(second.x - first.x).toBeGreaterThanOrEqual(20);
    expect([first.words, second.words]).toEqual([true, false]);
    expect(chart.now).toBeNull();
    expect(fillsThread({ fills: [{ at: 5, kind: "buy", sol: 0.3 }], open: true, width: 362, height: 210 })).toMatchObject({ now: 322, end: 42 });
    expect(fillsThread({ fills: [], open: true, width: 362, height: 210 }).marks).toEqual([]);
  });
});

describe("a prop firm account", () => {
  it("puts its levels in order and moves words that would touch", () => {
    const rungs = ladder([{ name: "Drawdown floor", value: 49_500 }, { name: "Daily limit", value: 50_500 }, { name: "Now", value: 51_140 }, { name: "Target", value: 53_000 }], 216);
    expect(rungs.map((rung) => rung.name)).toEqual(["Target", "Now", "Daily limit", "Drawdown floor"]);
    expect(rungs.every((rung) => rung.labelY < rung.y)).toBe(true);
    const close = ladder([{ name: "Target", value: 53_000 }, { name: "Now", value: 53_030 }, { name: "Drawdown floor", value: 49_500 }], 216);
    expect(close[1]).toMatchObject({ name: "Target" });
    expect(close[1].labelY).toBeGreaterThan(close[1].y);
    close.slice(1).forEach((rung, i) => expect(rung.labelY - close[i].labelY).toBeGreaterThanOrEqual(15));
  });

  it("draws profit and floor on one scale", () => {
    const chart = stepPair({ upper: [0, 300, 250], lower: [-2000, -1700, -1700], width: 362, height: 210 });
    expect(chart.upper.match(/H/g)).toHaveLength(2);
    expect(chart.end.x).toBe(300);
    expect(chart.area.endsWith("Z")).toBe(true);
    expect(chart.ticks.map((tick) => tick.value)).toContain(0);
    expect(chart.area).not.toContain("NaN");
  });
});
