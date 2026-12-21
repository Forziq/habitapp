// CSV import for the trading journal: parse the file, map its columns to trade fields with
// a saved template, and turn each row into a trade or a reason it can't be one.
import { TZDate } from "@date-fns/tz";
import { z } from "zod";
import { TIME_ZONE } from "./day";
import { parseDecimal, toMinor, type Direction } from "./trading";

export const DATE_ORDERS = ["ymd", "mdy", "dmy"] as const;
export type DateOrder = (typeof DATE_ORDERS)[number];
export const DATE_ORDER_LABELS: Record<DateOrder, string> = {
  ymd: "Year first (2026-12-21)",
  mdy: "Month first (12/21/2026)",
  dmy: "Day first (21/12/2026)",
};

export function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

const column = z.string().trim().min(1).max(100);

/**
 * Which column holds what. sides: the file has a direction column and entry/exit columns.
 * buySell: it has buy and sell columns instead (Tradovate), and whichever came first is the entry.
 */
export const csvMapping = z
  .object({
    mode: z.enum(["sides", "buySell"]),
    instrument: column,
    size: column,
    direction: column.optional(),
    entryTime: column.optional(),
    exitTime: column.optional(),
    entryPrice: column.optional(),
    exitPrice: column.optional(),
    buyTime: column.optional(),
    sellTime: column.optional(),
    buyPrice: column.optional(),
    sellPrice: column.optional(),
    pnl: column.optional(),
    /** Added together. */
    fees: z.array(column).max(5).default([]),
    /** The fee columns are signed like P&L (a cost is negative, as in MetaTrader). Otherwise a cost is positive. */
    feesSigned: z.boolean().default(false),
    stop: column.optional(),
    dateOrder: z.enum(DATE_ORDERS).default("ymd"),
    /** The time zone the file's times are in. */
    timeZone: z.string().trim().default(TIME_ZONE).refine(isTimeZone, "Unknown time zone."),
  })
  .superRefine((m, ctx) => {
    const needed = m.mode === "sides" ? (["direction", "entryTime", "entryPrice"] as const) : (["buyTime", "sellTime", "buyPrice", "sellPrice"] as const);
    for (const key of needed) {
      if (!m[key]) ctx.addIssue({ code: "custom", path: [key], message: "Pick a column." });
    }
  });
export type CsvMapping = z.output<typeof csvMapping>;

export const PRESETS = ["tradovate", "ninjatrader", "mt5"] as const;
export type Preset = (typeof PRESETS)[number];

export type PresetInfo = { label: string; source: "futures" | "forex"; how: string; mapping: CsvMapping };

/**
 * Starting points for common exports. The platforms don't publish their column names and versions
 * differ, so a preset only applies when its columns are in the file, and every field stays editable.
 */
export const PRESET_INFO: Record<Preset, PresetInfo> = {
  tradovate: {
    label: "Tradovate",
    source: "futures",
    how: "Account → Performance, then Download (CSV). Times are in the time zone set in Tradovate.",
    mapping: {
      mode: "buySell",
      instrument: "symbol",
      size: "qty",
      buyTime: "boughtTimestamp",
      sellTime: "soldTimestamp",
      buyPrice: "buyPrice",
      sellPrice: "sellPrice",
      pnl: "pnl",
      fees: [],
      feesSigned: false,
      dateOrder: "mdy",
      timeZone: TIME_ZONE,
    },
  },
  ninjatrader: {
    label: "NinjaTrader 8",
    source: "futures",
    how: "Trade Performance → Trades, right-click the grid → Export → CSV.",
    mapping: {
      mode: "sides",
      instrument: "Instrument",
      size: "Qty",
      direction: "Market pos.",
      entryTime: "Entry time",
      exitTime: "Exit time",
      entryPrice: "Entry price",
      exitPrice: "Exit price",
      pnl: "Profit",
      fees: ["Commission"],
      feesSigned: false,
      dateOrder: "mdy",
      timeZone: TIME_ZONE,
    },
  },
  mt5: {
    label: "MetaTrader 5",
    source: "forex",
    how: "History → right-click → Report → Open XML (Excel), keep the Positions table and save it as CSV. Times are the broker's server time.",
    mapping: {
      mode: "sides",
      instrument: "Symbol",
      size: "Volume",
      direction: "Type",
      entryTime: "Time",
      exitTime: "Time (2)",
      entryPrice: "Price",
      exitPrice: "Price (2)",
      stop: "S / L",
      pnl: "Profit",
      fees: ["Commission", "Swap"],
      feesSigned: true,
      dateOrder: "ymd",
      timeZone: "Etc/GMT-2",
    },
  },
};

export type CsvTable = { headers: string[]; rows: Record<string, string>[] };

function delimiterOf(firstLine: string): string {
  const counts = [",", ";", "\t"].map((d) => [d, firstLine.split(d).length] as const);
  return counts.sort((a, b) => b[1] - a[1])[0][0];
}

/** RFC 4180 CSV (quotes, doubled quotes, line breaks in quotes), comma, semicolon or tab separated. */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^\ufeff/, "");
  const delimiter = delimiterOf(source.split(/\r?\n/, 1)[0] ?? "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && field === "") quoted = true;
    else if (char === delimiter) {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

/** The first row names the columns; a repeated name gets " (2)", " (3)"… (MetaTrader repeats Time and Price). */
export function csvTable(text: string): CsvTable {
  const [head = [], ...body] = parseCsv(text);
  const seen = new Map<string, number>();
  const headers = head.map((raw) => {
    const name = raw.trim();
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return count === 1 ? name : `${name} (${count})`;
  });
  return { headers, rows: body.map((cells) => Object.fromEntries(headers.map((h, i) => [h, (cells[i] ?? "").trim()]))) };
}

/** The preset whose columns the file has, if any. */
export function detectPreset(headers: string[]): Preset | null {
  const have = new Set(headers);
  return (
    PRESETS.find((preset) => {
      const m = PRESET_INFO[preset].mapping;
      const needed = [m.instrument, m.size, m.direction, m.entryTime, m.entryPrice, m.buyTime, m.sellTime].filter(Boolean) as string[];
      return needed.every((name) => have.has(name));
    }) ?? null
  );
}

const TIME_RE = /(\d{1,2}):(\d{2})(?::(\d{2}))?(?:[.,](\d+))?\s*([AaPp][Mm])?/;

/** A wall-clock time in a file, read in its time zone. ISO times with an offset are taken as they are. */
export function parseDateTime(raw: string, order: DateOrder, timeZone: string): Date | null {
  const text = raw.trim();
  if (text === "") return null;
  if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/.test(text)) {
    const date = new Date(text);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const dateMatch = text.match(/^(\d{1,4})[-./](\d{1,2})[-./](\d{1,4})/);
  if (!dateMatch) return null;
  const [a, b, c] = dateMatch.slice(1, 4).map(Number);
  let year: number, month: number, day: number;
  if (dateMatch[1].length === 4) [year, month, day] = [a, b, c];
  else if (order === "dmy") [day, month, year] = [a, b, c];
  else [month, day, year] = [a, b, c];
  if (year < 100) year += 2000;
  const time = text.slice(dateMatch[0].length).match(TIME_RE);
  let hour = time ? Number(time[1]) : 0;
  const minute = time ? Number(time[2]) : 0;
  const second = time?.[3] ? Number(time[3]) : 0;
  const meridiem = time?.[5]?.toLowerCase();
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (meridiem === "pm" ? 12 : 0);
  }
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return null;
  const instant = new TZDate(year, month - 1, day, hour, minute, second, timeZone);
  if (instant.getDate() !== day) return null;
  return new Date(instant.getTime());
}

export function parseDirection(raw: string): Direction | null {
  const text = raw.trim().toLowerCase();
  if (/^(buy|long|b|bought|buy limit|buy stop)$/.test(text)) return "long";
  if (/^(sell|short|s|sold|sell limit|sell stop)$/.test(text)) return "short";
  return null;
}

/** A row as a trade, before it has an account, source or id. */
export type ImportedTrade = {
  instrument: string;
  direction: Direction;
  entryAt: Date;
  exitAt: Date | null;
  entryPrice: string;
  exitPrice: string | null;
  stopPrice: string | null;
  size: string;
  pnlMinor: number | null;
  feesMinor: number;
};

export type RowResult = { ok: true; trade: ImportedTrade } | { ok: false; error: string };

function positive(decimal: string | null): string | null {
  if (decimal === null) return null;
  const abs = decimal.replace(/^-/, "");
  return Number(abs) === 0 ? null : abs;
}

/** One row through the mapping. */
export function mapRow(row: Record<string, string>, mapping: CsvMapping): RowResult {
  const cell = (name: string | undefined) => (name ? (row[name] ?? "").trim() : "");
  const instrument = cell(mapping.instrument);
  if (!instrument) return { ok: false, error: "No instrument." };
  const size = positive(parseDecimal(cell(mapping.size)));
  if (!size) return { ok: false, error: "No size." };
  const time = (name: string | undefined) => parseDateTime(cell(name), mapping.dateOrder, mapping.timeZone);

  let direction: Direction | null;
  let entryAt: Date | null;
  let exitAt: Date | null;
  let entryPrice: string | null;
  let exitPrice: string | null;
  if (mapping.mode === "buySell") {
    const bought = time(mapping.buyTime);
    const sold = time(mapping.sellTime);
    if (!bought && !sold) return { ok: false, error: "No buy or sell time." };
    const buyPrice = parseDecimal(cell(mapping.buyPrice));
    const sellPrice = parseDecimal(cell(mapping.sellPrice));
    // Whichever side happened first opened the trade.
    direction = !sold || (bought && bought.getTime() <= sold.getTime()) ? "long" : "short";
    [entryAt, exitAt] = direction === "long" ? [bought, sold] : [sold, bought];
    [entryPrice, exitPrice] = direction === "long" ? [buyPrice, sellPrice] : [sellPrice, buyPrice];
  } else {
    direction = parseDirection(cell(mapping.direction));
    if (!direction) return { ok: false, error: `“${cell(mapping.direction) || "(empty)"}” isn't long or short.` };
    entryAt = time(mapping.entryTime);
    exitAt = time(mapping.exitTime);
    if (cell(mapping.exitTime) && !exitAt) return { ok: false, error: `Can't read the exit time “${cell(mapping.exitTime)}”.` };
    entryPrice = parseDecimal(cell(mapping.entryPrice));
    exitPrice = parseDecimal(cell(mapping.exitPrice));
  }
  if (!entryAt) return { ok: false, error: "Can't read the entry time." };
  if (exitAt && exitAt.getTime() < entryAt.getTime()) return { ok: false, error: "The exit is before the entry." };
  if (!entryPrice) return { ok: false, error: "No entry price." };

  const pnl = parseDecimal(cell(mapping.pnl));
  if (mapping.pnl && cell(mapping.pnl) && pnl === null) return { ok: false, error: `Can't read the P&L “${cell(mapping.pnl)}”.` };
  let feesMinor = 0;
  for (const name of mapping.fees) {
    const fee = parseDecimal(cell(name));
    if (fee !== null) feesMinor += mapping.feesSigned ? -toMinor(fee) : toMinor(fee);
  }
  const stop = positive(parseDecimal(cell(mapping.stop)));
  return {
    ok: true,
    trade: {
      instrument,
      direction,
      entryAt,
      exitAt,
      entryPrice,
      exitPrice: exitAt ? exitPrice : null,
      stopPrice: stop,
      size,
      pnlMinor: pnl === null ? null : toMinor(pnl),
      feesMinor,
    },
  };
}

/** Same instrument, times and size: the same trade (§6 dedupe). Empty, matching nothing, while one of those is missing. */
export function dedupeKey(trade: { instrument: string | null; entryAt: Date; entryTimeKnown?: boolean; exitAt: Date | null; size: string | null }): string {
  if (!trade.instrument || !trade.size || trade.entryTimeKnown === false) return "";
  const size = trade.size.includes(".") ? trade.size.replace(/0+$/, "").replace(/\.$/, "") : trade.size;
  return [trade.instrument.trim().toUpperCase(), trade.entryAt.getTime(), trade.exitAt?.getTime() ?? "", size].join("|");
}
