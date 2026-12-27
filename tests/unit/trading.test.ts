import { describe, expect, it } from "vitest";
import { csvMapping, csvTable, dedupeKey, detectPreset, mapRow, parseCsv, parseDateTime, PRESET_INFO } from "@/lib/trade-csv";
import { formatPnl, formatR, marketSession, minorToDecimal, netMinor, parseDecimal, parseMoney, tradeR, tradingStats, type StatTrade } from "@/lib/trading";

describe("parseDecimal and parseMoney", () => {
  it.each([
    ["1234.5", "1234.5"],
    ["$1,234.50", "1234.50"],
    ["(25.00)", "-25.00"],
    ["$(25.00)", "-25.00"],
    ["-3", "-3"],
    ["−3.25", "-3.25"],
    ["1 234,56", "1234.56"],
    ["1.234,56", "1234.56"],
    ["1,234", "1234"],
    ["0,5", "0.5"],
    [".75", "0.75"],
    ["+12", "12"],
    ["-0.00", "0.00"],
    ["12.30 USD", "12.30"],
    ["007", "7"],
  ])("reads %s as %s", (raw, expected) => {
    expect(parseDecimal(raw)).toBe(expected);
  });

  it.each(["", "  ", "abc", "1.2.3", "--4", null, undefined])("rejects %s", (raw) => {
    expect(parseDecimal(raw as string)).toBeNull();
  });

  it("keeps money in whole minor units, rounding half away from zero", () => {
    expect(parseMoney("12.345")).toBe(1235);
    expect(parseMoney("-12.345")).toBe(-1235);
    expect(parseMoney("12.344")).toBe(1234);
    expect(parseMoney("0.1")).toBe(10);
    expect(parseMoney("1,000,000.01")).toBe(100000001);
    expect(minorToDecimal(-1205, "EUR")).toBe("-12.05");
    expect(minorToDecimal(7, "EUR")).toBe("0.07");
  });

  it("counts SOL in lamports and shows as many decimals as it needs", () => {
    expect(minorToDecimal(79_500_000, "SOL")).toBe("0.0795");
    expect(minorToDecimal(-1_000_000_001, "SOL")).toBe("-1.000000001");
    expect(minorToDecimal(2_000_000_000, "SOL")).toBe("2.00");
    expect(minorToDecimal(0, "SOL")).toBe("0.00");
    expect(formatPnl(79_500_000, "SOL")).toBe("+0.0795 SOL");
    expect(formatPnl(-1_234_567_891, "SOL")).toBe("−1.2346 SOL");
    expect(formatPnl(5_000, "SOL")).toBe("+0.000005 SOL");
    expect(formatPnl(0, "SOL")).toBe("0.00 SOL");
  });

  it("formats signed P&L and R", () => {
    expect(formatPnl(1250, "USD")).toBe("+$12.50");
    expect(formatPnl(-300, "EUR")).toBe("−€3.00");
    expect(formatPnl(0, "GBP")).toBe("£0.00");
    expect(formatR(1.5)).toBe("+1.50R");
    expect(formatR(-1)).toBe("−1.00R");
    expect(netMinor(1000, 250)).toBe(750);
    expect(netMinor(null, 250)).toBeNull();
  });
});

describe("tradeR", () => {
  it("measures a long from the stop", () => {
    expect(tradeR({ direction: "long", entryPrice: "100", exitPrice: "106", stopPrice: "98" })).toBe(3);
    expect(tradeR({ direction: "long", entryPrice: "100", exitPrice: "98", stopPrice: "98" })).toBe(-1);
  });

  it("measures a short the other way", () => {
    expect(tradeR({ direction: "short", entryPrice: "1.0850", exitPrice: "1.0820", stopPrice: "1.0870" })).toBe(1.5);
  });

  it("has no R without a stop, an exit or a stop on the right side", () => {
    expect(tradeR({ direction: "long", entryPrice: "100", exitPrice: "106", stopPrice: null })).toBeNull();
    expect(tradeR({ direction: "long", entryPrice: "100", exitPrice: null, stopPrice: "98" })).toBeNull();
    expect(tradeR({ direction: "long", entryPrice: "100", exitPrice: "106", stopPrice: "101" })).toBeNull();
    expect(tradeR({ direction: "short", entryPrice: "100", exitPrice: "96", stopPrice: "100" })).toBeNull();
  });
});

describe("tradingStats", () => {
  // Winter: Dublin is on UTC. 21 Dec 2026 is a Monday.
  const trade = (net: number | null, extra: Partial<StatTrade> = {}): StatTrade => ({
    net,
    r: null,
    setup: null,
    entryAt: new Date("2026-12-21T09:30:00Z"),
    emotions: [],
    mood: null,
    ...extra,
  });

  it("works out the headline numbers, leaving breakevens out of the win rate", () => {
    const stats = tradingStats([
      trade(1000, { r: 2 }),
      trade(500, { r: 1 }),
      trade(-500, { r: -1 }),
      trade(0),
      trade(null, { r: 5 }),
    ]);
    expect(stats.open).toBe(1);
    expect(stats.overall).toMatchObject({
      trades: 4,
      wins: 2,
      losses: 1,
      breakevens: 1,
      net: 1000,
      expectancy: 250,
      avgWin: 750,
      avgLoss: -500,
      profitFactor: 3,
      avgR: 0.67,
      rTrades: 3,
    });
    expect(stats.overall.winRate).toBeCloseTo(2 / 3);
  });

  it("has no win rate or profit factor without trades, and ∞ without losses", () => {
    expect(tradingStats([]).overall).toMatchObject({ trades: 0, winRate: null, profitFactor: null, expectancy: null, avgR: null });
    expect(tradingStats([trade(100)]).overall.profitFactor).toBe(Infinity);
  });

  it("adds the results up trade by trade, oldest first, leaving open trades out", () => {
    const at = (time: string) => new Date(`2026-12-21T${time}:00Z`);
    const { curve } = tradingStats([
      trade(-300, { entryAt: at("15:00") }),
      trade(1000, { entryAt: at("09:30") }),
      trade(null, { entryAt: at("10:00") }),
      trade(200, { entryAt: at("16:00") }),
    ]);
    expect(curve.map((point) => [point.net, point.total])).toEqual([[1000, 1000], [-300, 700], [200, 900]]);
    expect(curve[0].at).toBe(at("09:30").getTime());
    expect(curve.map((point) => point.outcome)).toEqual(["win", "loss", "win"]);
    expect(tradingStats([]).curve).toEqual([]);
  });

  it("says on each point which trade moved it, and lets a Solana trade break even", () => {
    const { curve } = tradingStats([trade(12, { id: 7, name: "Brindlo", solIn: 0.3, outcome: "breakeven" }), trade(-5)]);
    expect(curve[0]).toMatchObject({ tradeId: 7, name: "Brindlo", solIn: 0.3, outcome: "breakeven" });
    expect(curve[1]).toMatchObject({ tradeId: null, name: "Trade", solIn: null, outcome: "loss" });
  });

  it("groups by setup, weekday and hour in Dublin time", () => {
    const stats = tradingStats([
      trade(100, { setup: "ORB" }),
      trade(-50, { setup: "ORB", entryAt: new Date("2026-12-22T14:05:00Z") }),
      trade(300),
      // 23:30 UTC on a summer Sunday is 00:30 on Monday in Dublin.
      trade(200, { entryAt: new Date("2026-06-14T23:30:00Z") }),
    ]);
    expect(stats.bySetup.map((g) => [g.label, g.trades, g.net])).toEqual([
      ["No setup", 2, 500],
      ["ORB", 2, 50],
    ]);
    expect(stats.byWeekday.map((g) => [g.label, g.trades])).toEqual([
      ["Monday", 3],
      ["Tuesday", 1],
    ]);
    expect(stats.byHour.map((g) => g.label)).toEqual(["00:00", "09:00", "14:00"]);
    expect(stats.bySetup[0].enough).toBe(false);
  });

  it("puts the dearest mistake first, and the best habit", () => {
    const mistake = (name: string) => ({ name, polarity: "mistake" as const });
    const good = (name: string) => ({ name, polarity: "positive" as const });
    const stats = tradingStats([
      trade(-100, { tags: [mistake("FOMO")] }),
      trade(-900, { tags: [mistake("Oversized"), mistake("FOMO")] }),
      trade(300, { tags: [mistake("Early exit"), good("Followed plan")] }),
      trade(50, { tags: [good("Patient entry")] }),
      trade(700),
    ]);
    expect(stats.byMistake.map((g) => [g.label, g.trades, g.net])).toEqual([
      ["FOMO", 2, -1000],
      ["Oversized", 1, -900],
      ["Early exit", 1, 300],
    ]);
    expect(stats.byGood.map((g) => [g.label, g.net])).toEqual([["Followed plan", 300], ["Patient entry", 50]]);
  });

  it("groups by market and session, and leaves both out for a trade without a market", () => {
    const at = (time: string) => ({ market: "GBPJPY", entryAt: new Date(`2026-12-21T${time}:00Z`) });
    const stats = tradingStats([trade(10, at("15:45")), trade(20, at("09:00")), trade(30, at("02:00")), trade(40)]);
    expect(stats.byMarket.map((g) => [g.label, g.net])).toEqual([["GBPJPY", 60]]);
    expect(stats.bySession.map((g) => [g.label, g.net])).toEqual([["Asia", 30], ["London", 20], ["New York", 10]]);
  });

  it("goes by each city's own clock, also when only one has changed it", () => {
    const session = (at: string) => marketSession(new Date(at));
    // Winter: New York opens at 13:00 UTC and shuts at 22:00.
    expect([session("2026-12-21T07:59:00Z"), session("2026-12-21T08:00:00Z"), session("2026-12-21T12:59:00Z"), session("2026-12-21T13:00:00Z"), session("2026-12-21T22:00:00Z")]).toEqual(["Asia", "London", "London", "New York", "Asia"]);
    // 16 Mar 2026: America is on summer time already, Britain isn't.
    expect([session("2026-03-16T07:59:00Z"), session("2026-03-16T08:00:00Z"), session("2026-03-16T12:00:00Z")]).toEqual(["Asia", "London", "New York"]);
  });

  it("counts a trade in each of its emotions, and groups by the session's mood", () => {
    const stats = tradingStats([
      trade(100, { emotions: ["Calm", "Focused"], mood: 4 }),
      trade(-100, { emotions: ["Anxious"], mood: 2 }),
      trade(50, { mood: 4 }),
      trade(10),
    ]);
    expect(stats.byEmotion.map((g) => [g.label, g.trades])).toEqual([
      ["No emotion", 2],
      ["Anxious", 1],
      ["Calm", 1],
      ["Focused", 1],
    ]);
    expect(stats.byMood.map((g) => [g.label, g.trades, g.net])).toEqual([
      ["2 · Low", 1, -100],
      ["4 · Good", 2, 150],
      ["Not asked", 1, 10],
    ]);
  });

  it("marks a group with enough trades", () => {
    const stats = tradingStats(Array.from({ length: 10 }, () => trade(10, { setup: "Pullback" })));
    expect(stats.bySetup[0].enough).toBe(true);
  });
});

describe("parseCsv and csvTable", () => {
  it("handles quotes, doubled quotes, line breaks in quotes and a BOM", () => {
    expect(parseCsv('\ufeffa,b\n"x, y","say ""hi"""\n"two\nlines",3\r\n')).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"'],
      ["two\nlines", "3"],
    ]);
  });

  it("picks semicolons or tabs when the file uses them, and skips empty lines", () => {
    expect(parseCsv("a;b\n1;2\n\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
    expect(parseCsv("a\tb\n1\t2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("numbers repeated column names", () => {
    const table = csvTable("Time,Symbol,Time,Price,Price\n1,EURUSD,2,3,4");
    expect(table.headers).toEqual(["Time", "Symbol", "Time (2)", "Price", "Price (2)"]);
    expect(table.rows[0]["Price (2)"]).toBe("4");
  });
});

describe("parseDateTime", () => {
  it("reads each date order in the file's time zone", () => {
    expect(parseDateTime("2026-12-21 09:30:05", "ymd", "Europe/Dublin")?.toISOString()).toBe("2026-12-21T09:30:05.000Z");
    expect(parseDateTime("2026.07.01 09:30", "ymd", "Europe/Dublin")?.toISOString()).toBe("2026-07-01T08:30:00.000Z");
    expect(parseDateTime("12/21/2026 9:30:05 PM", "mdy", "America/New_York")?.toISOString()).toBe("2026-12-22T02:30:05.000Z");
    expect(parseDateTime("12/21/2026 12:15:00 AM", "mdy", "UTC")?.toISOString()).toBe("2026-12-21T00:15:00.000Z");
    expect(parseDateTime("21/12/2026 14:00", "dmy", "Etc/GMT-2")?.toISOString()).toBe("2026-12-21T12:00:00.000Z");
    expect(parseDateTime("2026-12-21T09:30:00Z", "mdy", "Asia/Tokyo")?.toISOString()).toBe("2026-12-21T09:30:00.000Z");
  });

  it("rejects what isn't a real time", () => {
    expect(parseDateTime("", "ymd", "UTC")).toBeNull();
    expect(parseDateTime("yesterday", "ymd", "UTC")).toBeNull();
    expect(parseDateTime("2026-02-30 10:00", "ymd", "UTC")).toBeNull();
    expect(parseDateTime("13/13/2026 10:00", "mdy", "UTC")).toBeNull();
    expect(parseDateTime("2026-12-21 25:00", "ymd", "UTC")).toBeNull();
  });
});

describe("presets and mapRow", () => {
  it("reads a Tradovate Performance export, working out the side from which fill came first", () => {
    const { headers, rows } = csvTable(
      [
        "symbol,_priceFormat,_priceFormatType,_tickSize,buyFillId,sellFillId,qty,buyPrice,sellPrice,pnl,boughtTimestamp,soldTimestamp,duration",
        "MESH7,-2,0,0.25,1,2,2,6012.25,6015.50,$32.50,12/21/2026 14:31:05,12/21/2026 14:40:10,9min 5sec",
        "MESH7,-2,0,0.25,3,4,1,6020.00,6018.00,$(10.00),12/21/2026 15:10:00,12/21/2026 15:02:30,7min 30sec",
      ].join("\n"),
    );
    expect(detectPreset(headers)).toBe("tradovate");
    const mapping = PRESET_INFO.tradovate.mapping;
    const long = mapRow(rows[0], mapping);
    const short = mapRow(rows[1], mapping);
    expect(long).toEqual({
      ok: true,
      trade: {
        instrument: "MESH7",
        direction: "long",
        entryAt: new Date("2026-12-21T14:31:05Z"),
        exitAt: new Date("2026-12-21T14:40:10Z"),
        entryPrice: "6012.25",
        exitPrice: "6015.50",
        stopPrice: null,
        size: "2",
        pnlMinor: 3250,
        feesMinor: 0,
      },
    });
    expect(short.ok && short.trade).toMatchObject({ direction: "short", entryPrice: "6018.00", exitPrice: "6020.00", pnlMinor: -1000 });
  });

  it("reads a NinjaTrader trades export", () => {
    const { headers, rows } = csvTable(
      [
        "Trade number,Instrument,Account,Strategy,Market pos.,Qty,Entry price,Exit price,Entry time,Exit time,Entry name,Exit name,Profit,Cum. net profit,Commission,MAE,MFE,ETD,Bars",
        '1,NQ 03-27,Sim101,,Short,1,21500.25,21480.00,12/21/2026 2:31:05 PM,12/21/2026 2:45:00 PM,Sell,Buy,$405.00,$401.10,$3.90,$50.00,$500.00,$95.00,14',
      ].join("\n"),
    );
    expect(detectPreset(headers)).toBe("ninjatrader");
    const result = mapRow(rows[0], PRESET_INFO.ninjatrader.mapping);
    expect(result.ok && result.trade).toMatchObject({
      instrument: "NQ 03-27",
      direction: "short",
      entryAt: new Date("2026-12-21T14:31:05Z"),
      pnlMinor: 40500,
      feesMinor: 390,
    });
  });

  it("reads a MetaTrader 5 positions table with its repeated columns and signed fees", () => {
    const { headers, rows } = csvTable(
      [
        "Time,Position,Symbol,Type,Volume,Price,S / L,T / P,Time,Price,Commission,Swap,Profit",
        "2026.12.21 10:31:05,123456,EURUSD,sell,0.50,1.08450,1.08650,,2026.12.21 12:01:00,1.08250,-3.50,-0.40,100.00",
        "2026.12.21 13:00:00,123457,EURUSD,balance,,,,,,,,,",
      ].join("\n"),
    );
    expect(detectPreset(headers)).toBe("mt5");
    const result = mapRow(rows[0], PRESET_INFO.mt5.mapping);
    expect(result).toEqual({
      ok: true,
      trade: {
        instrument: "EURUSD",
        direction: "short",
        entryAt: new Date("2026-12-21T08:31:05Z"),
        exitAt: new Date("2026-12-21T10:01:00Z"),
        entryPrice: "1.08450",
        exitPrice: "1.08250",
        stopPrice: "1.08650",
        size: "0.50",
        pnlMinor: 10000,
        feesMinor: 390,
      },
    });
    expect(mapRow(rows[1], PRESET_INFO.mt5.mapping)).toEqual({ ok: false, error: "No size." });
  });

  it("explains rows it can't use", () => {
    const mapping = csvMapping.parse({ mode: "sides", instrument: "i", size: "q", direction: "d", entryTime: "t", entryPrice: "p", exitTime: "x", pnl: "pl" });
    const row = { i: "ES", q: "1", d: "Long", t: "2026-12-21 10:00", p: "6000", x: "2026-12-21 11:00", pl: "50" };
    expect(mapRow(row, mapping).ok).toBe(true);
    expect(mapRow({ ...row, i: "" }, mapping)).toEqual({ ok: false, error: "No instrument." });
    expect(mapRow({ ...row, d: "flat" }, mapping)).toEqual({ ok: false, error: "“flat” isn't long or short." });
    expect(mapRow({ ...row, t: "soon" }, mapping)).toEqual({ ok: false, error: "Can't read the entry time." });
    expect(mapRow({ ...row, x: "2026-12-21 09:00" }, mapping)).toEqual({ ok: false, error: "The exit is before the entry." });
    expect(mapRow({ ...row, pl: "lots" }, mapping)).toEqual({ ok: false, error: "Can't read the P&L “lots”." });
    expect(mapRow({ ...row, x: "" }, mapping)).toMatchObject({ ok: true, trade: { exitAt: null, exitPrice: null } });
  });

  it("needs the columns its mode uses, and a real time zone", () => {
    expect(csvMapping.safeParse({ mode: "sides", instrument: "i", size: "q" }).success).toBe(false);
    expect(csvMapping.safeParse({ mode: "buySell", instrument: "i", size: "q", buyTime: "a", sellTime: "b", buyPrice: "c", sellPrice: "d", timeZone: "Mars/Base" }).success).toBe(false);
  });

  it("treats the same instrument, times and size as one trade", () => {
    const base = { instrument: "es", entryAt: new Date(1000), exitAt: new Date(2000), size: "1.0" };
    expect(dedupeKey(base)).toBe(dedupeKey({ ...base, instrument: " ES ", size: "1" }));
    expect(dedupeKey(base)).not.toBe(dedupeKey({ ...base, size: "2" }));
    expect(dedupeKey(base)).not.toBe(dedupeKey({ ...base, exitAt: null }));
  });
});
