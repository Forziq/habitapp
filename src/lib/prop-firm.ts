// A prop firm account (§6): how far the target is, and how much can still be lost before a rule is
// broken. Every rule is a number Egor copies from his firm's page. Money is in minor units, after fees.
import { addDays, TIME_ZONE, zonedParts } from "./day";
import { marketClosed } from "./market-days";
import { formatMoney } from "./money";
import type { StageRules } from "./practice-rules";
import { replayStage, type PayoutBlocker, type Consistency, type RuleKey, type StageDay, type StageStatus } from "./prop-engine";

export const PROP_STAGES = ["evaluation", "funded"] as const;
export type PropStage = (typeof PROP_STAGES)[number];
export const STAGE_LABELS: Record<PropStage, string> = { evaluation: "Evaluation", funded: "Funded" };

/** What the lowest allowed balance follows. */
export const DRAWDOWN_KINDS = ["static", "end_of_day", "intraday"] as const;
export type DrawdownKind = (typeof DRAWDOWN_KINDS)[number];
export const DRAWDOWN_LABELS: Record<DrawdownKind, string> = { static: "Fixed", end_of_day: "End of day", intraday: "Intraday" };
export const DRAWDOWN_NOTES: Record<DrawdownKind, string> = {
  static: "The floor stays where it started.",
  end_of_day: "The floor follows your best end-of-day balance.",
  intraday: "The floor follows your best balance after any trade. Open profit isn’t known here, so your firm’s floor can be higher.",
};

export type PropRules = {
  /** The balance the account started with. */
  sizeMinor: number;
  targetMinor: number | null;
  dailyLossMinor: number | null;
  drawdownMinor: number;
  drawdownKind: DrawdownKind;
  /** A trailing floor stops rising here. null: it never stops. */
  floorStopsMinor: number | null;
  /** The best day may be at most this much of the whole profit, in percent. */
  consistencyPercent: number | null;
};

/** A closed trade: its result after fees and the firm's day it closed on. In the order they closed. */
export type PropTrade = { day: string; net: number };

/** The account at the end of a day. floor: the lowest balance allowed during it. */
export type PropDay = StageDay;

export type PropStatus = Pick<StageStatus, "balance" | "profit" | "today" | "target" | "daily" | "drawdown" | "daysTraded" | "days"> & {
  consistency: Consistency | null;
  /** The first rule that was broken, and when. */
  broken: { rule: RuleKey; day: string } | null;
  /** The target is made, and no rule stands in the way. */
  reached: boolean;
};

/** The firm's day a moment belongs to. startsAt is when it begins, in Dublin unless another zone is given: at 23:00 the next one starts. */
export function propDay(at: Date, startsAt: string, timeZone = TIME_ZONE): string {
  const { date, hour, minute } = zonedParts(at, timeZone);
  const time = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  // A day that starts in the afternoon or evening is named after the next morning.
  if (startsAt >= "12:00") return time >= startsAt ? addDays(date, 1) : date;
  return time < startsAt ? addDays(date, -1) : date;
}

export const isTradingDay = (day: string): boolean => marketClosed(day) === null;

const FLOOR_OF = { static: "fixed", end_of_day: "end_of_day", intraday: "every_high" } as const;

function engineRules({ sizeMinor, targetMinor, dailyLossMinor, drawdownMinor, drawdownKind, floorStopsMinor, consistencyPercent }: PropRules): StageRules {
  return {
    kind: "evaluation",
    start: sizeMinor,
    target: targetMinor,
    maxLoss: { limit: drawdownMinor, floor: FLOOR_OF[drawdownKind], open: false, stopsAt: floorStopsMinor, afterPayout: null, onBreak: "end" },
    dailyLoss: dailyLossMinor === null ? null : { limit: dailyLossMinor, percentOfOpen: null, open: false, onBreak: "end" },
    bestDay: consistencyPercent === null ? null : { percent: consistencyPercent, pass: true, payout: false },
    tradingDays: null, winningDays: null, timeLimit: null, gap: null, size: null, stop: null, risk: null, flatBy: null, overnight: null, weekend: null, shortest: null, news: null, payout: null,
  };
}

/** A real account: only its firm says when it's over, so every trade counts. */
export function propStatus(rules: PropRules, trades: PropTrade[], today: string): PropStatus {
  const { balance, profit, today: net, target, daily, drawdown, daysTraded, consistency, days, breaks } = replayStage({
    rules: engineRules(rules),
    startDay: trades[0]?.day ?? today,
    today,
    trades: trades.map((trade, i) => ({ id: i, day: trade.day, openDay: null, at: i, entryAt: null, net: trade.net, worst: null, best: null, size: null, hasStop: true, risk: null, news: null })),
    keepCounting: true,
  });
  const broken = breaks[0] ? { rule: breaks[0].rule, day: breaks[0].day } : null;
  return { balance, profit, today: net, target, daily, drawdown, daysTraded, consistency, broken, reached: target?.left === 0 && !broken && (consistency === null || consistency.kept), days };
}

/** What can still be lost today, and the rule that would be broken first. */
export function roomToday({ daily, drawdown }: Pick<PropStatus, "daily" | "drawdown">): { left: number; rule: "daily_loss" | "drawdown" } {
  return daily && daily.left <= drawdown.left ? { left: daily.left, rule: "daily_loss" } : { left: drawdown.left, rule: "drawdown" };
}

export const RULE_LABELS: Record<RuleKey, string> = {
  daily_loss: "daily loss limit",
  drawdown: "drawdown floor",
  size: "size limit",
  stop: "stop rule",
  risk: "risk limit",
  flat_by: "flat-by time",
  overnight: "overnight rule",
  weekend: "weekend rule",
  shortest: "shortest time in a trade",
  news: "news rule",
  time_limit: "time limit",
  gap: "rule on days without a trade",
};

/** "$1,000" or "$412.50": cents only when there are any. */
export function shortMoney(minor: number, currency: string): string {
  return formatMoney(minor, currency).replace(/\.00$/, "");
}

/** What is still in the way of passing, or of a payout. */
export function blockerText(blocker: PayoutBlocker, currency: string): string {
  switch (blocker.what) {
    case "days":
      return `${blocker.left} more trading ${blocker.left === 1 ? "day" : "days"}`;
    case "winning_days":
      return `${blocker.left} more winning ${blocker.left === 1 ? "day" : "days"}${blocker.profit > 1 ? ` of ${shortMoney(blocker.profit, currency)}` : ""}`;
    case "best_day":
      return `Best day is ${blocker.share}% of the profit, ${blocker.limit}% at most. It evens out at ${shortMoney(blocker.profitNeeded, currency)}`;
    case "least":
      return `${shortMoney(blocker.most, currency)} is under the smallest payout of ${shortMoney(blocker.least, currency)}`;
    case "profit":
      return "No profit to take out yet";
  }
}
