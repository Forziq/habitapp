// The trading journal (§6): one trades model for every source. Money is kept in integer
// minor units (cents, or lamports for SOL) and prices and sizes as decimal strings, so nothing is ever a float
// until it is shown or turned into a ratio.
import { dublinParts, weekdayIndex, zonedParts } from "./day";

/** Solana trades are built from a wallet's transactions; the others are logged or imported. */
export const TRADE_SOURCES = ["futures", "forex", "solana"] as const;
export type TradeSource = (typeof TRADE_SOURCES)[number];
/** The sources trades can be logged or imported for. */
export const LOGGED_SOURCES = ["futures", "forex"] as const satisfies readonly TradeSource[];
export const SOURCE_LABELS: Record<TradeSource, string> = { futures: "Futures", forex: "Forex", solana: "Solana" };

/** The two halves of the journal, each with its own days, screens and lists. A trade's side follows from its source. */
export const TRADING_SIDES = ["futures_forex", "solana"] as const;
export type TradingSide = (typeof TRADING_SIDES)[number];
export const SIDE_LABELS: Record<TradingSide, string> = { futures_forex: "Futures & forex", solana: "Solana" };
const JOURNAL_PATHS: Record<TradingSide, string> = { futures_forex: "/track/trading", solana: "/track/trading/solana" };

export function sideOf(source: TradeSource): TradingSide {
  return source === "solana" ? "solana" : "futures_forex";
}

export function journalPath(side: TradingSide): string {
  return JOURNAL_PATHS[side];
}

export function dayPath(side: TradingSide, date: string): string {
  return `${JOURNAL_PATHS[side]}/day/${date}`;
}

/** live: real money. paper: a demo account in real time. backtest: practice on past charts. */
export const TRADE_KINDS = ["live", "paper", "backtest"] as const;
export type TradeKind = (typeof TRADE_KINDS)[number];
export const KIND_LABELS: Record<TradeKind, string> = { live: "Live", paper: "Paper", backtest: "Backtest" };

/** What the Trading tab switches between. Backtests are apart from both. */
export const TRADING_MODES = ["paper", "live"] as const satisfies readonly TradeKind[];
export type TradingMode = (typeof TRADING_MODES)[number];

export function isTradeKind(value: unknown): value is TradeKind {
  return (TRADE_KINDS as readonly unknown[]).includes(value);
}

export const DIRECTIONS = ["long", "short"] as const;
export type Direction = (typeof DIRECTIONS)[number];
export const DIRECTION_LABELS: Record<Direction, string> = { long: "Long", short: "Short" };

export const BIASES = ["long", "short", "neutral"] as const;
export type Bias = (typeof BIASES)[number];
export const BIAS_LABELS: Record<Bias, string> = { long: "Long", short: "Short", neutral: "Neutral" };

export const TAG_POLARITIES = ["mistake", "positive"] as const;
export type TagPolarity = (typeof TAG_POLARITIES)[number];

export const RULE_RESULTS = ["followed", "broken"] as const;
export type RuleResult = (typeof RULE_RESULTS)[number];

/** What marks a rule by itself. conditions: followed when everything the trade's setup asks for was there. */
export const RULE_AUTOS = ["conditions"] as const;

/** Why a rule that marks itself has the result it has on a trade, or what it's waiting for. */
export function autoRuleWhy({ setup, conditions }: { setup: { name: string } | null; conditions: { met: boolean | null }[] }, result: RuleResult | null): string {
  const missing = conditions.filter((one) => one.met === false).length;
  // The setup's conditions can have changed since the trade was marked, which leaves its result alone.
  const marked = conditions.length > 0 && conditions.every((one) => one.met !== null);
  if (result === "followed") return marked && missing === 0 ? "Every condition was there" : "Every condition it had then was there";
  if (result === "broken") return marked && missing > 0 ? `${missing} ${missing === 1 ? "condition was" : "conditions were"} missing` : "A condition it had then was missing";
  if (!setup) return "Waits for a setup";
  return conditions.length === 0 ? `“${setup.name}” has no conditions yet` : "Waits for the conditions";
}

/** The pre-session mood tap: the only mood the app asks for (§6). */
export const MOODS = [1, 2, 3, 4, 5] as const;
export const MOOD_LABELS: Record<number, string> = { 1: "Awful", 2: "Low", 3: "Okay", 4: "Good", 5: "Great" };
export const MOOD_REASON = "Asked only before trading: the reviews compare it with rule breaks and results.";

/** A planned trade is watched or ordered, then filled, not filled or skipped. Backtests have no plans. */
export const PLAN_KINDS = ["live", "paper"] as const satisfies readonly TradeKind[];
export type PlanKind = (typeof PLAN_KINDS)[number];

export const PLAN_STATUSES = ["watching", "order_placed", "filled", "not_filled", "skipped"] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];
export const PLAN_STATUS_LABELS: Record<PlanStatus, string> = {
  watching: "Watching",
  order_placed: "Order placed",
  filled: "Filled",
  not_filled: "Not filled",
  skipped: "Skipped",
};
/** Still to be answered: nothing has come of the plan yet. */
export const OPEN_PLAN_STATUSES = ["watching", "order_placed"] as const satisfies readonly PlanStatus[];
/** Ended without a trade: these have a reason and a review of their own. */
export const MISSED_PLAN_STATUSES = ["not_filled", "skipped"] as const satisfies readonly PlanStatus[];
export type MissedPlanStatus = (typeof MISSED_PLAN_STATUSES)[number];

export function isOpenPlan(status: PlanStatus): boolean {
  return (OPEN_PLAN_STATUSES as readonly PlanStatus[]).includes(status);
}
export function isMissedPlan(status: PlanStatus): status is MissedPlanStatus {
  return (MISSED_PLAN_STATUSES as readonly PlanStatus[]).includes(status);
}

/** Reasons offered as buttons. Any other can be typed. */
export const PLAN_REASONS: Record<MissedPlanStatus, string[]> = {
  not_filled: ["Price never got there", "I cancelled it"],
  skipped: ["The setup didn't confirm", "I changed my mind", "I missed it"],
};

export const PRICE_AFTER = ["hit_target", "hit_stop", "went_nowhere"] as const;
export type PriceAfter = (typeof PRICE_AFTER)[number];
export const PRICE_AFTER_LABELS: Record<PriceAfter, string> = { hit_target: "Would have hit target", hit_stop: "Would have hit stop", went_nowhere: "Went nowhere" };

/** Why a day had no trades. */
export const NO_TRADE_REASONS = ["order_not_filled", "no_setup", "stayed_out", "couldnt_trade"] as const;
export type NoTradeReason = (typeof NO_TRADE_REASONS)[number];
export const NO_TRADE_LABELS: Record<NoTradeReason, string> = {
  order_not_filled: "Order not filled",
  no_setup: "No setup",
  stayed_out: "Stayed out on purpose",
  couldnt_trade: "Couldn't trade",
};

/** What a trade needs before it counts in the stats. */
export const NEEDED_DETAILS = ["instrument", "direction", "entryTime", "entryPrice", "size"] as const;
export type NeededDetail = (typeof NEEDED_DETAILS)[number];
export const DETAIL_LABELS: Record<NeededDetail, string> = {
  instrument: "instrument",
  direction: "direction",
  entryTime: "entry time",
  entryPrice: "entry price",
  size: "size",
};

export function missingDetails(trade: { instrument: string | null; direction: Direction | null; entryTimeKnown: boolean; entryPrice: string | null; size: string | null }): NeededDetail[] {
  const known: Record<NeededDetail, boolean> = {
    instrument: !!trade.instrument,
    direction: !!trade.direction,
    entryTime: trade.entryTimeKnown,
    entryPrice: !!trade.entryPrice,
    size: !!trade.size,
  };
  return NEEDED_DETAILS.filter((detail) => !known[detail]);
}

/** "MES long", or what is known of it. */
export function tradeName({ instrument, direction, source }: { instrument: string | null; direction: Direction | null; source?: TradeSource }, fallback: string): string {
  // A token is only ever bought, so there's no direction to tell.
  if (source === "solana" && instrument) return instrument;
  if (!instrument && !direction) return fallback;
  return [instrument ?? fallback, direction].filter(Boolean).join(" ");
}

/** The review of a plan, a trade or a day: three short parts, about decisions and not results. */
export type CoachReview = {
  wentWrong: string;
  didWell: string;
  nextTime: string;
  /** The whole review in one line. Older ones have none. */
  headline?: string;
  /** What the screenshots didn't show clearly enough to fill in. */
  couldntRead: string | null;
  reviewedAt: string;
  /** The OpenRouter model that wrote it. Claude did when there is none. */
  model?: string;
  /** There were screenshots, and that model can't see them. */
  textOnly?: boolean;
};

/** Set when OpenRouter did a job in place of Claude. */
export type ReviewOrigin = Required<Pick<CoachReview, "model" | "textOnly">>;

export const CURRENCY_RE = /^[A-Z]{3}$/;
const UNSIGNED_RE = /^\d+(\.\d+)?$/;

/** Groups with fewer trades than this are shown greyed out, without a judgement. */
export const MIN_GROUP = 10;

/**
 * Cleans a number as platforms export it: "$1,234.50", "(25.00)", "1 234,5", "−3".
 * Returns a plain decimal string ("1234.50", "-25.00") or null when it isn't a number.
 */
export function parseDecimal(raw: string | number | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  let text = String(raw).trim();
  if (text === "") return null;
  let negative = false;
  text = text.replace(/[\s\u00a0\u202f'$€£¥]/g, "").replace(/[A-Za-z]{3}$/, "").replace(/^[A-Za-z]{3}/, "");
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  if (/^[-−–]/.test(text)) {
    negative = !negative;
    text = text.slice(1);
  } else if (text.startsWith("+")) {
    text = text.slice(1);
  }
  const lastComma = text.lastIndexOf(",");
  const lastDot = text.lastIndexOf(".");
  if (lastComma !== -1 && lastDot !== -1) {
    // Both: whichever comes last is the decimal mark.
    text = lastComma > lastDot ? text.replace(/\./g, "").replace(",", ".") : text.replace(/,/g, "");
  } else if (lastComma !== -1) {
    // Only commas: one comma followed by 1–2 digits is a decimal comma, anything else groups thousands.
    const decimals = text.length - lastComma - 1;
    text = text.split(",").length === 2 && decimals > 0 && decimals <= 2 ? text.replace(",", ".") : text.replace(/,/g, "");
  }
  if (text.startsWith(".")) text = `0${text}`;
  if (!UNSIGNED_RE.test(text)) return null;
  text = text.replace(/^0+(?=\d)/, "");
  return negative && !/^0(\.0+)?$/.test(text) ? `-${text}` : text;
}

export const SOL_CURRENCY = "SOL";

/** SOL is counted in lamports, every other currency in hundredths. */
export function minorPerUnit(currency: string): number {
  return currency === SOL_CURRENCY ? 1_000_000_000 : 100;
}

/** A decimal string in minor units (2 decimals), rounded half away from zero. */
export function toMinor(decimal: string): number {
  const negative = decimal.startsWith("-");
  const [whole, fraction = ""] = (negative ? decimal.slice(1) : decimal).split(".");
  const padded = `${fraction}000`;
  let minor = Number(whole) * 100 + Number(padded.slice(0, 2));
  if (Number(padded[2]) >= 5) minor += 1;
  if (!Number.isSafeInteger(minor)) throw new RangeError("Amount too large.");
  return negative && minor !== 0 ? -minor : minor;
}

/** Money as typed or exported, in minor units, or null when it isn't a number. */
export function parseMoney(raw: string | number | null | undefined): number | null {
  const decimal = parseDecimal(raw);
  return decimal === null ? null : toMinor(decimal);
}

/** "12.50" for 1250. SOL keeps every lamport, without zeros at the end: "0.0795". */
export function minorToDecimal(minor: number, currency: string): string {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  const perUnit = minorPerUnit(currency);
  const digits = String(perUnit).length - 1;
  const text = `${sign}${Math.floor(abs / perUnit)}.${String(abs % perUnit).padStart(digits, "0")}`;
  return currency === SOL_CURRENCY ? text.replace(/(\.\d\d\d*?)0+$/, "$1") : text;
}

/** "0.0795 SOL": four decimals, more for an amount too small to show in them. */
export function formatSol(sol: number): string {
  const decimals = sol === 0 || sol >= 0.0001 ? 4 : 9;
  return `${sol.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: decimals })} SOL`;
}

/** "+$12.50", "−€3.00", "+0.0795 SOL": always signed, for P&L. */
export function formatPnl(minor: number, currency: string): string {
  const amount = currency === SOL_CURRENCY ? formatSol(Math.abs(minor) / minorPerUnit(currency)) : new Intl.NumberFormat("en-GB", { style: "currency", currency, currencyDisplay: "narrowSymbol" }).format(Math.abs(minor) / 100);
  if (minor === 0) return amount;
  return `${minor > 0 ? "+" : "−"}${amount}`;
}

/** The figure of an amount in SOL without the word: "+1.454", "−0.0004". */
export function solFigure(minor: number): string {
  const sol = Math.abs(minor) / minorPerUnit(SOL_CURRENCY);
  const digits = sol === 0 || sol >= 0.0005 ? 3 : 5;
  return `${minor > 0 ? "+" : minor < 0 ? "−" : ""}${sol.toFixed(digits)}`;
}

/** As short as an amount can be, for a day or a bar: whole units, or SOL to three decimals (".046"), since a day often moves less than a hundredth. */
export function shortPnl(minor: number, currency: string): string {
  const sign = minor > 0 ? "+" : minor < 0 ? "−" : "";
  if (currency === SOL_CURRENCY) {
    const sol = Math.abs(minor) / minorPerUnit(currency);
    const text = sol >= 1 ? sol.toFixed(sol >= 100 ? 0 : 1) : sol.toFixed(3).replace(/^0/, "");
    return text === ".000" ? "0" : `${sign}${text}`;
  }
  const whole = Math.round(Math.abs(minor) / 100);
  return `${whole === 0 ? "" : sign}${whole >= 10_000 ? `${Math.round(whole / 1000)}k` : whole}`;
}

/** "+1.9R": one decimal is all a chart or a row can use. */
export function shortR(r: number): string {
  const text = Math.abs(r).toFixed(1);
  return `${text === "0.0" ? "" : r > 0 ? "+" : "−"}${text}R`;
}

export function formatR(r: number): string {
  return `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r).toFixed(2)}R`;
}

/** P&L after fees. Null while the trade is open (no P&L yet). */
export function netMinor(pnlMinor: number | null, feesMinor: number): number | null {
  return pnlMinor === null ? null : pnlMinor - feesMinor;
}

export type RInput = { direction: Direction | null; entryPrice: string | null; exitPrice: string | null; stopPrice: string | null };

/**
 * Realised R from prices: the move from entry to exit over the risk from entry to stop.
 * Null without a direction, an entry, an exit or a stop, or when the stop isn't on the losing side of the entry.
 * Fees aren't in it: it measures the trade, not the account.
 */
export function tradeR({ direction, entryPrice, exitPrice, stopPrice }: RInput): number | null {
  if (direction === null || entryPrice === null || exitPrice === null || stopPrice === null) return null;
  const entry = Number(entryPrice);
  const exit = Number(exitPrice);
  const stop = Number(stopPrice);
  const risk = direction === "long" ? entry - stop : stop - entry;
  if (!(risk > 0)) return null;
  const move = direction === "long" ? exit - entry : entry - exit;
  return Math.round((move / risk) * 100) / 100;
}

export type Outcome = "win" | "loss" | "breakeven";
export const OUTCOME_WORDS: Record<Outcome, string> = { win: "won", loss: "lost", breakeven: "broke even" };
export function outcomeOf(net: number): Outcome {
  return net > 0 ? "win" : net < 0 ? "loss" : "breakeven";
}

/** One trade as the stats need it. */
export type StatTrade = {
  /** The trade itself, for a chart that opens it. */
  id?: number;
  /** Net P&L in minor units; null while open (left out of the stats). */
  net: number | null;
  r: number | null;
  setup: string | null;
  entryAt: Date;
  emotions: string[];
  /** The pre-session mood of the trade's day. */
  mood: number | null;
  /** Forex only: the result in pips. */
  pips?: number | null;
  /** Solana only: a result close to nothing is a breakeven there. Left out: any gain is a win. */
  outcome?: Outcome | null;
  /** Solana only: the SOL put in. */
  solIn?: number | null;
  /** What it was: "MES long". */
  name?: string;
  /** The rules marked on it that were broken. null: no rule was marked. */
  broken?: string[] | null;
  /** Its tags, by what they say about it. */
  tags?: { name: string; polarity: TagPolarity }[];
  /** Everything its setup asks for was there. null: not checked. */
  ready?: boolean | null;
  /** Futures and forex only: what was traded. Left out: the market and the session say nothing. */
  market?: string | null;
};

export type StatLine = {
  trades: number;
  wins: number;
  losses: number;
  breakevens: number;
  /** wins ÷ (wins + losses); breakevens are left out. Null with neither. */
  winRate: number | null;
  net: number;
  /** Mean net P&L per trade (minor units, rounded). */
  expectancy: number | null;
  avgWin: number | null;
  avgLoss: number | null;
  /** Σ wins ÷ |Σ losses|. Infinity with no losses, null with no trades. */
  profitFactor: number | null;
  /** Mean R of the trades that have one. */
  avgR: number | null;
  rTrades: number;
  /** Their R together. */
  totalR: number | null;
  /** Pips made and lost, over the forex trades. Null with none. */
  pips: number | null;
};

export type StatGroup = StatLine & { key: string; label: string; enough: boolean };

/** The running total after a trade, in minor units, with the trade that moved it. */
export type CurvePoint = {
  at: number;
  net: number;
  total: number;
  tradeId: number | null;
  name: string;
  outcome: Outcome;
  /** Solana only: the SOL put in. */
  solIn: number | null;
};

/** A trade's result in R, for the bars. */
export type RResult = { at: number; name: string; r: number };

export type TradingStats = {
  overall: StatLine;
  /** The running total, trade by trade, oldest first. */
  curve: CurvePoint[];
  open: number;
  bySetup: StatGroup[];
  byWeekday: StatGroup[];
  byHour: StatGroup[];
  byEmotion: StatGroup[];
  byMood: StatGroup[];
  /** By mistake tag, the dearest first. A trade with two is in both, so they don't add up. */
  byMistake: StatGroup[];
  /** The same for what was done well, the best first. */
  byGood: StatGroup[];
  /** Two groups at most: everything the setup asks for was there, then something missing. */
  byConditions: StatGroup[];
  /** Futures and forex only, like the session. */
  byMarket: StatGroup[];
  bySession: StatGroup[];
  /** Two groups at most: kept, then broken. Trades without a marked rule are in neither. */
  byRules: StatGroup[];
  /** By the mood before the session: trades with a rule marked, and those that broke one. */
  moodRules: { mood: number; marked: number; broken: number }[];
  /** How often each rule was broken, the most first. */
  brokenRules: { name: string; trades: number }[];
  /** The trades that had a stop, oldest first. */
  results: RResult[];
};

const WEEKDAY_LABELS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function mean(values: number[]): number | null {
  return values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length;
}

function line(trades: StatTrade[]): StatLine {
  const nets = trades.map((t) => t.net as number);
  const ended = (outcome: Outcome) => trades.filter((t) => (t.outcome ?? outcomeOf(t.net!)) === outcome).map((t) => t.net!);
  const wins = ended("win");
  const losses = ended("loss");
  const winSum = wins.reduce((a, b) => a + b, 0);
  const lossSum = losses.reduce((a, b) => a + b, 0);
  const rs = trades.flatMap((t) => (t.r === null ? [] : [t.r]));
  const pips = trades.flatMap((t) => (t.pips == null ? [] : [t.pips]));
  const round = (value: number | null) => (value === null ? null : Math.round(value));
  const avgR = mean(rs);
  return {
    trades: trades.length,
    wins: wins.length,
    losses: losses.length,
    breakevens: trades.length - wins.length - losses.length,
    winRate: wins.length + losses.length === 0 ? null : wins.length / (wins.length + losses.length),
    net: nets.reduce((a, b) => a + b, 0),
    expectancy: round(mean(nets)),
    avgWin: round(mean(wins)),
    avgLoss: round(mean(losses)),
    profitFactor: trades.length === 0 ? null : losses.length === 0 ? (wins.length ? Infinity : null) : winSum / Math.abs(lossSum),
    avgR: avgR === null ? null : Math.round(avgR * 100) / 100,
    rTrades: rs.length,
    totalR: rs.length === 0 ? null : Math.round(rs.reduce((a, b) => a + b, 0) * 100) / 100,
    pips: pips.length === 0 ? null : Math.round(pips.reduce((a, b) => a + b, 0) * 10) / 10,
  };
}

/** The trades by group, the largest group first unless there's an order. A trade can be in several. */
export function group<T extends StatTrade>(trades: T[], keysOf: (t: T) => { key: string; label: string }[], order?: string[]): StatGroup[] {
  const buckets = new Map<string, { label: string; trades: T[] }>();
  for (const trade of trades) {
    for (const { key, label } of keysOf(trade)) {
      const bucket = buckets.get(key) ?? { label, trades: [] };
      bucket.trades.push(trade);
      buckets.set(key, bucket);
    }
  }
  const groups = [...buckets].map(([key, { label, trades: members }]) => ({ key, label, ...line(members), enough: members.length >= MIN_GROUP }));
  if (order) return groups.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  return groups.sort((a, b) => b.trades - a.trades || a.label.localeCompare(b.label));
}

function runningTotal(closed: StatTrade[]): CurvePoint[] {
  let total = 0;
  return [...closed]
    .sort((a, b) => a.entryAt.getTime() - b.entryAt.getTime())
    .map((trade) => ({
      at: trade.entryAt.getTime(),
      net: trade.net!,
      total: (total += trade.net!),
      tradeId: trade.id ?? null,
      name: trade.name ?? "Trade",
      outcome: trade.outcome ?? outcomeOf(trade.net!),
      solIn: trade.solIn ?? null,
    }));
}

function brokenRules(closed: StatTrade[]): TradingStats["brokenRules"] {
  const counts = new Map<string, number>();
  for (const rule of closed.flatMap((t) => t.broken ?? [])) counts.set(rule, (counts.get(rule) ?? 0) + 1);
  return [...counts].map(([name, trades]) => ({ name, trades })).sort((a, b) => b.trades - a.trades || a.name.localeCompare(b.name));
}

function moodRules(closed: StatTrade[]): TradingStats["moodRules"] {
  return MOODS.flatMap((mood) => {
    const own = closed.filter((t) => t.mood === mood && t.broken != null);
    return own.length === 0 ? [] : [{ mood, marked: own.length, broken: own.filter((t) => t.broken!.length > 0).length }];
  });
}

export const MARKET_SESSIONS = ["Asia", "London", "New York"] as const;
export type MarketSession = (typeof MARKET_SESSIONS)[number];
const OFFICE_HOURS = { from: 8, to: 17 };

/** Which session a moment is in, by each city's own clock. While London and New York are both open it's New York; what is left is Asia. */
export function marketSession(at: Date): MarketSession {
  const open = (timeZone: string) => {
    const { hour } = zonedParts(at, timeZone);
    return hour >= OFFICE_HOURS.from && hour < OFFICE_HOURS.to;
  };
  return open("America/New_York") ? "New York" : open("Europe/London") ? "London" : "Asia";
}

const tagged = (polarity: TagPolarity) => (trade: StatTrade) => (trade.tags ?? []).filter((tag) => tag.polarity === polarity).map(({ name }) => ({ key: name, label: name }));

/** Win rate, average R, expectancy and P&L by setup, weekday, hour (Dublin, at entry), emotion and mood. */
export function tradingStats(all: StatTrade[]): TradingStats {
  const closed = all.filter((t) => t.net !== null);
  const hourOrder = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, "0"));
  return {
    overall: line(closed),
    curve: runningTotal(closed),
    open: all.length - closed.length,
    bySetup: group(closed, (t) => [t.setup ? { key: t.setup, label: t.setup } : { key: "", label: "No setup" }]),
    byWeekday: group(
      closed,
      (t) => {
        const index = weekdayIndex(dublinParts(t.entryAt).date);
        return [{ key: String(index), label: WEEKDAY_LABELS[index] }];
      },
      WEEKDAY_LABELS.map((_, i) => String(i)),
    ),
    byHour: group(
      closed,
      (t) => {
        const hour = String(dublinParts(t.entryAt).hour).padStart(2, "0");
        return [{ key: hour, label: `${hour}:00` }];
      },
      hourOrder,
    ),
    byEmotion: group(closed, (t) => (t.emotions.length ? t.emotions.map((e) => ({ key: e, label: e })) : [{ key: "", label: "No emotion" }])),
    byMood: group(
      closed,
      (t) => [t.mood === null ? { key: "", label: "Not asked" } : { key: String(t.mood), label: `${t.mood} · ${MOOD_LABELS[t.mood]}` }],
      ["1", "2", "3", "4", "5", ""],
    ),
    byMistake: group(closed, tagged("mistake")).sort((a, b) => a.net - b.net),
    byGood: group(closed, tagged("positive")).sort((a, b) => b.net - a.net),
    byConditions: group(closed, (t) => (t.ready == null ? [] : [t.ready ? { key: "met", label: "Everything there" } : { key: "missing", label: "Something missing" }]), ["met", "missing"]),
    byMarket: group(closed, (t) => (t.market ? [{ key: t.market, label: t.market }] : [])),
    bySession: group(closed, (t) => (t.market ? [marketSession(t.entryAt)].map((name) => ({ key: name, label: name })) : []), [...MARKET_SESSIONS]),
    byRules: group(closed, (t) => (t.broken ? [t.broken.length > 0 ? { key: "broken", label: "A rule broken" } : { key: "kept", label: "Rules kept" }] : []), ["kept", "broken"]),
    moodRules: moodRules(closed),
    brokenRules: brokenRules(closed),
    results: closed
      .flatMap((t) => (t.r === null ? [] : [{ at: t.entryAt.getTime(), name: t.name ?? "Trade", r: t.r }]))
      .sort((a, b) => a.at - b.at),
  };
}
