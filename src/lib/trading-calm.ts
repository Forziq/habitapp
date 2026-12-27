// Settings → Trading: how loud a result is, and the figures that put one in proportion. Each idea has its own
// control. Limits aren't part of it: what's left to lose, a full stop's cost and a broken rule always show.
import { z } from "zod";
import type { CurvePoint, Outcome, RResult, StatGroup } from "./trading";

const choice = <const T extends readonly number[]>(values: T) => z.literal(values);

export const RATES_FROM = [10, 20, 30] as const;
export const SIZE_DRIFT = [0, 25, 50, 100] as const;
export const COMPARE_LAST = [0, 10, 20, 50] as const;

/** One setting for each idea. The first part of a name keeps them together in the list of settings. */
export const calmFields = {
  tradingHideUntilWrap: z.boolean().describe("Hides what futures and forex trades, days and accounts came to in the app, from the start of a market day until its wrap-up is saved. Limits show as full losses left. Solana and what Claude reads stay as they are."),
  tradingNeutralColours: z.boolean().describe("Trading results in the text colour, won solid and lost outlined, in place of green and red."),
  tradingLead: z.enum(["rules", "r", "money"]).describe("What is biggest on the trading pages: whether the rules were kept, the result in R, or money. Unless it's money, amounts stay hidden until Egor asks for them. Distances to a limit always show."),
  tradingWriteFirst: z.boolean().describe("The trading wrap-up shows the day's result only once it's saved."),
  tradingCalendar: z.enum(["rules", "result"]).describe("What a day in the trading calendar shows."),
  tradingFoldTotals: z.enum(["session", "always", "never"]).describe("When the trading period's net and its line are folded away. session: from the day's plan or first trade until its wrap-up."),
  tradingRateRange: z.boolean().describe("The trading win rate as the range it's likely in, not as one figure."),
  tradingRatesFrom: choice(RATES_FROM).describe("How many trades there have to be before a rate is shown."),
  tradingWithoutBest: z.boolean().describe("Shows the trading net without its best trade."),
  tradingSizeDrift: choice(SIZE_DRIFT).describe("A note when a trade risks this many percent more than usual. 0: never."),
  tradingLuck: z.boolean().describe("Shows trades by rules kept or broken against won or lost."),
  tradingLosingRuns: z.boolean().describe("Shows a losing run next to the run that is normal at his win rate."),
  tradingPlannedLoss: z.boolean().describe("A loss that kept the rules and its stop is called a planned loss."),
  tradingCompareLast: choice(COMPARE_LAST).describe("The last so many trades against as many before them. 0: never."),
};
export type CalmSettings = { [Key in keyof typeof calmFields]: z.output<(typeof calmFields)[Key]> };

/** The same choices under short names, for the trading pages. */
export type TradingCalm = {
  hideUntilWrap: boolean;
  neutralColours: boolean;
  lead: CalmSettings["tradingLead"];
  writeFirst: boolean;
  calendar: CalmSettings["tradingCalendar"];
  foldTotals: CalmSettings["tradingFoldTotals"];
  rateRange: boolean;
  ratesFrom: CalmSettings["tradingRatesFrom"];
  withoutBest: boolean;
  sizeDrift: CalmSettings["tradingSizeDrift"];
  luck: boolean;
  losingRuns: boolean;
  plannedLoss: boolean;
  compareLast: CalmSettings["tradingCompareLast"];
};

export function calmOf(settings: CalmSettings): TradingCalm {
  return {
    hideUntilWrap: settings.tradingHideUntilWrap,
    neutralColours: settings.tradingNeutralColours,
    lead: settings.tradingLead,
    writeFirst: settings.tradingWriteFirst,
    calendar: settings.tradingCalendar,
    foldTotals: settings.tradingFoldTotals,
    rateRange: settings.tradingRateRange,
    ratesFrom: settings.tradingRatesFrom,
    withoutBest: settings.tradingWithoutBest,
    sizeDrift: settings.tradingSizeDrift,
    luck: settings.tradingLuck,
    losingRuns: settings.tradingLosingRuns,
    plannedLoss: settings.tradingPlannedLoss,
    compareLast: settings.tradingCompareLast,
  };
}

export const DEFAULT_CALM_SETTINGS: CalmSettings = {
  tradingHideUntilWrap: true,
  tradingNeutralColours: true,
  tradingLead: "rules",
  tradingWriteFirst: true,
  tradingCalendar: "rules",
  tradingFoldTotals: "session",
  tradingRateRange: true,
  tradingRatesFrom: 20,
  tradingWithoutBest: true,
  tradingSizeDrift: 50,
  tradingLuck: true,
  tradingLosingRuns: true,
  tradingPlannedLoss: true,
  tradingCompareLast: 20,
};

/** Every idea off: the journal as it was before. */
export const CALM_SETTINGS_OFF: CalmSettings = {
  tradingHideUntilWrap: false,
  tradingNeutralColours: false,
  tradingLead: "money",
  tradingWriteFirst: false,
  tradingCalendar: "result",
  tradingFoldTotals: "never",
  tradingRateRange: false,
  tradingRatesFrom: 10,
  tradingWithoutBest: false,
  tradingSizeDrift: 0,
  tradingLuck: false,
  tradingLosingRuns: false,
  tradingPlannedLoss: false,
  tradingCompareLast: 0,
};

export const DEFAULT_CALM = calmOf(DEFAULT_CALM_SETTINGS);

// The lock -----------------------------------------------------------------------------------------------

/** Results of futures and forex are out of sight. date: the day whose wrap-up brings them back. */
export type TradingLock = { locked: boolean; date: string };

/** What stands in a result's place while it's locked. */
export const AFTER_WRAP_UP = "Shows after your wrap-up";

/** The choices while results are locked: the rules lead, and nothing is shown that says how the trades went. */
export const lockedCalm = (calm: TradingCalm): TradingCalm => ({ ...calm, lead: "rules", calendar: "rules", foldTotals: "never", luck: false, withoutBest: false, plannedLoss: false, compareLast: 0 });

const AMOUNT = String.raw`\d[\d.,]*`;
const RESULT = new RegExp([
  String.raw`[$€£¥]\s*${AMOUNT}`,
  String.raw`${AMOUNT}\s*(?:[$€£¥]|(?:usd|eur|gbp|dollars?|euros?|pounds?|pips?)\b)`,
  String.raw`\b(?:usd|eur|gbp)\s*${AMOUNT}`,
  String.raw`${AMOUNT}\s*R\b`,
].join("|"), "i");

/** Whether someone's words have an amount of money, pips or R in them, so they'd give a hidden result away. */
export const saysResult = (...texts: (string | null | undefined)[]): boolean => texts.some((text) => !!text && RESULT.test(text));

// Rules --------------------------------------------------------------------------------------------------

/** What the rules marked on a trade say. null: none was marked. */
export type RulesKept = "kept" | "broken" | null;

export const rulesKept = (broken: string[] | null | undefined): RulesKept => (broken == null ? null : broken.length > 0 ? "broken" : "kept");

/** A little more than a full stop is slippage. */
const FULL_STOP = -1.1;

/** A loss that was part of the plan: every marked rule kept, and it stopped where it was meant to. */
export function isPlannedLoss({ outcome, r, rules }: { outcome: Outcome | null; r: number | null; rules: RulesKept }): boolean {
  return outcome === "loss" && rules === "kept" && r !== null && r >= FULL_STOP;
}

export type DayRules = { kept: number; broken: number; /** No rule marked yet. */ unchecked: number; /** Trades past the day's maximum. */ over: number; verdict: "kept" | "broken" | "unchecked" };

/** How a day went by its rules. Too many trades breaks one as well. Null without trades. */
export function dayRules(trades: { rules: RulesKept; /** Not over yet, so there is nothing to check. */ open?: boolean }[], maxTrades: number | null): DayRules | null {
  if (trades.length === 0) return null;
  const count = (rules: RulesKept) => trades.filter((trade) => trade.rules === rules && (rules !== null || !trade.open)).length;
  const [kept, broken, unchecked] = [count("kept"), count("broken"), count(null)];
  const over = maxTrades === null ? 0 : Math.max(0, trades.length - maxTrades);
  return { kept, broken, unchecked, over, verdict: broken + over > 0 ? "broken" : unchecked > 0 || kept === 0 ? "unchecked" : "kept" };
}

/** "All rules kept", "1 broke a rule, 1 over the maximum", "2 not checked yet" */
export function dayRulesWords({ kept, broken, unchecked, over, verdict }: DayRules): string {
  if (verdict === "kept") return kept === 1 ? "Rules kept" : "All rules kept";
  return [broken > 0 && `${broken} broke a rule`, over > 0 && `${over} over the maximum`, unchecked > 0 && `${unchecked} not checked yet`].filter(Boolean).join(", ") || "Still open";
}

// Luck and proportion --------------------------------------------------------------------------------------

const Z = 1.96;

/** The range a win rate is likely in (Wilson, 95%). Null without a trade that was won or lost. */
export function winRange(wins: number, losses: number): { low: number; high: number } | null {
  const n = wins + losses;
  if (n === 0) return null;
  const rate = wins / n;
  const middle = rate + Z ** 2 / (2 * n);
  const reach = Z * Math.sqrt((rate * (1 - rate)) / n + Z ** 2 / (4 * n ** 2));
  const whole = 1 + Z ** 2 / n;
  return { low: Math.max(0, (middle - reach) / whole), high: Math.min(1, (middle + reach) / whole) };
}

export type WithoutBest = { name: string; best: number; total: number; rest: number; /** The one trade is the whole gain. */ carries: boolean };

function without(trades: { name: string; result: number }[]): WithoutBest | null {
  if (trades.length < 2) return null;
  const top = trades.reduce((best, trade) => (trade.result > best.result ? trade : best));
  if (top.result <= 0) return null;
  const total = trades.reduce((sum, trade) => sum + trade.result, 0);
  const rest = total - top.result;
  return { name: top.name, best: top.result, total, rest, carries: total > 0 && rest <= 0 };
}

/** The net without its best trade, in minor units. Null with one trade, or when none made anything. */
export const netWithoutBest = (curve: Pick<CurvePoint, "name" | "net">[]) => without(curve.map(({ name, net }) => ({ name, result: net })));
/** The same in R, over the trades that had a stop. */
export const rWithoutBest = (results: Pick<RResult, "name" | "r">[]) => without(results.map(({ name, r }) => ({ name, result: r })));

export type Luck = Record<"kept" | "broken", { won: number; lost: number }>;

/** Rules kept or broken against won or lost. Null when no rule was ever marked. */
export function luckOf(byRules: Pick<StatGroup, "key" | "wins" | "losses">[]): Luck | null {
  if (byRules.length === 0) return null;
  const side = (key: string) => {
    const found = byRules.find((one) => one.key === key);
    return { won: found?.wins ?? 0, lost: found?.losses ?? 0 };
  };
  return { kept: side("kept"), broken: side("broken") };
}

/** Trades a losing run is judged over. */
export const RUN_OVER = 50;

/** The chance of at least `run` losses in a row somewhere in `over` trades. */
function chanceOfRun(run: number, lossRate: number, over: number): number {
  // streaks[k]: the chance that the last k trades were lost and the run hasn't happened yet.
  let streaks = [1, ...Array<number>(run - 1).fill(0)];
  let happened = 0;
  for (let i = 0; i < over; i++) {
    happened += streaks[run - 1] * lossRate;
    const alive = streaks.reduce((sum, chance) => sum + chance, 0);
    streaks = [alive * (1 - lossRate), ...streaks.slice(0, -1).map((chance) => chance * lossRate)];
  }
  return happened;
}

/** The longest losing run to expect in 50 trades: one this long comes up at least every other time. */
export function normalRun(winRate: number, over = RUN_OVER): number {
  if (winRate >= 1) return 0;
  if (winRate <= 0) return over;
  let run = 0;
  while (run < over && chanceOfRun(run + 1, 1 - winRate, over) >= 0.5) run++;
  return run;
}

/** Losses in a row up to the latest trade. One that broke even neither adds to it nor ends it. Oldest first. */
export function losingRun(outcomes: Outcome[]): number {
  let run = 0;
  for (const outcome of outcomes.toReversed()) {
    if (outcome === "win") break;
    if (outcome === "loss") run++;
  }
  return run;
}

// Size ----------------------------------------------------------------------------------------------------

/** How many trades back "usual" looks, and the fewest it needs. */
const USUAL = { over: 20, least: 10 };

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** What a trade usually risks, going by the ones before it (oldest first; null: not known). Null with too few. */
export function usualRisk(before: (number | null)[]): number | null {
  const known = before.filter((risk) => risk !== null && risk > 0).slice(-USUAL.over) as number[];
  return known.length < USUAL.least ? null : median(known);
}

export type SizeNote = { /** 1.6: sixty percent more than usual. */ times: number; /** How the trade before it ended. */ after: "win" | "loss" | null };

/** A note when a trade risks at least this many percent more than usual. */
export function sizeNote(risk: number | null, usual: number | null, percent: number, previous: Outcome | null): SizeNote | null {
  if (percent === 0 || risk === null || usual === null || usual <= 0 || risk < usual * (1 + percent / 100)) return null;
  return { times: Math.round((risk / usual) * 10) / 10, after: previous === "win" || previous === "loss" ? previous : null };
}

/** "Risks 1.6× your usual, after a win" */
export const sizeNoteWords = ({ times, after }: SizeNote) => `Risks ${times}× your usual${after ? `, after a ${after}` : ""}`;

// The latest trades ---------------------------------------------------------------------------------------

export type FormTrade = { id: number; net: number | null; r: number | null; outcome: Outcome | null; rules: RulesKept; /** What it could lose, or on Solana what was put in. */ risk: number | null };

export type FormSpan = { /** Mean R of those with a stop. */ avgR: number | null; /** Mean net, in minor units. */ average: number; winRate: number | null; /** Of the trades with a rule marked. */ rules: { kept: number; marked: number } };

function span(trades: FormTrade[]): FormSpan {
  const mean = (values: number[]) => (values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length);
  const avgR = mean(trades.flatMap(({ r }) => (r === null ? [] : [r])));
  const [wins, losses] = [trades.filter(({ outcome }) => outcome === "win").length, trades.filter(({ outcome }) => outcome === "loss").length];
  return {
    avgR: avgR === null ? null : Math.round(avgR * 100) / 100,
    average: Math.round(mean(trades.map(({ net }) => net!)) ?? 0),
    winRate: wins + losses === 0 ? null : wins / (wins + losses),
    rules: { kept: trades.filter(({ rules }) => rules === "kept").length, marked: trades.filter(({ rules }) => rules !== null).length },
  };
}

export type RecentForm = {
  /** Null when it's off, or while there's no run of two. normal: null with too few trades to say. */
  run: { losses: number; normal: number | null } | null;
  /** Null when it's off. last and before are null until there are enough trades. */
  compare: { size: number; trades: number; last: FormSpan | null; before: FormSpan | null } | null;
  /** The trades that risked more than usual, by id. */
  sizes: Record<number, SizeNote>;
};

/** How the latest trades compare with the ones before. Every trade of one side and kind, oldest first. */
export function recentForm(trades: FormTrade[], { losingRuns, compareLast, sizeDrift, ratesFrom }: Pick<TradingCalm, "losingRuns" | "compareLast" | "sizeDrift" | "ratesFrom">): RecentForm {
  const closed = trades.filter((trade) => trade.net !== null && trade.outcome !== null);
  const outcomes = closed.map((trade) => trade.outcome!);
  const losses = losingRun(outcomes);
  const rate = span(closed).winRate;
  const sizes: RecentForm["sizes"] = {};
  if (sizeDrift > 0) {
    trades.forEach((trade, i) => {
      const before = trades.slice(0, i);
      const note = sizeNote(trade.risk, usualRisk(before.map(({ risk }) => risk)), sizeDrift, before.at(-1)?.outcome ?? null);
      if (note) sizes[trade.id] = note;
    });
  }
  return {
    run: losingRuns && losses >= 2 ? { losses, normal: closed.length >= ratesFrom && rate !== null ? normalRun(rate) : null } : null,
    compare: compareLast === 0 ? null : {
      size: compareLast,
      trades: closed.length,
      ...(closed.length >= compareLast * 2 ? { last: span(closed.slice(-compareLast)), before: span(closed.slice(-compareLast * 2, -compareLast)) } : { last: null, before: null }),
    },
    sizes,
  };
}
