// A prop firm account (§6): how far the target is, and how much can still be lost before a rule is
// broken. Every rule is a number Egor copies from his firm's page. Money is in minor units, after fees.
import { addDays, dublinParts, weekdayIndex } from "./day";
import { formatMoney } from "./money";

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
export type PropDay = { day: string; net: number; balance: number; floor: number };

export type BrokenRule = "daily_loss" | "drawdown";

export type PropStatus = {
  balance: number;
  profit: number;
  today: number;
  target: { goal: number; left: number; part: number } | null;
  daily: { limit: number; left: number } | null;
  drawdown: { floor: number; left: number };
  daysTraded: number;
  consistency: {
    limit: number;
    best: { day: string; net: number } | null;
    /** The best day's share of the profit, in percent. null without a profit. */
    share: number | null;
    kept: boolean;
    /** The whole profit at which the best day is small enough. */
    profitNeeded: number | null;
  } | null;
  /** The first rule that was broken, and when. */
  broken: { rule: BrokenRule; day: string } | null;
  /** The target is made, and no rule stands in the way. */
  reached: boolean;
  days: PropDay[];
};

/** The firm's day a moment belongs to. startsAt is when it begins, in Dublin: at 23:00 the next one starts. */
export function propDay(at: Date, startsAt: string): string {
  const { date, hour, minute } = dublinParts(at);
  const time = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  // A day that starts in the afternoon or evening is named after the next morning.
  if (startsAt >= "12:00") return time >= startsAt ? addDays(date, 1) : date;
  return time < startsAt ? addDays(date, -1) : date;
}

export const isTradingDay = (day: string): boolean => weekdayIndex(day) < 5;

export function propStatus(rules: PropRules, trades: PropTrade[], today: string): PropStatus {
  const { sizeMinor, targetMinor, dailyLossMinor, drawdownMinor, drawdownKind, floorStopsMinor, consistencyPercent } = rules;
  const days: PropDay[] = [];
  let balance = sizeMinor;
  let high = sizeMinor;
  let broken: PropStatus["broken"] = null;
  const floorNow = () => {
    if (drawdownKind === "static") return sizeMinor - drawdownMinor;
    const trailing = high - drawdownMinor;
    return floorStopsMinor === null ? trailing : Math.min(trailing, floorStopsMinor);
  };

  for (const { day, net } of trades) {
    let current = days.at(-1);
    if (current?.day !== day) {
      if (drawdownKind === "end_of_day") high = Math.max(high, balance);
      current = { day, net: 0, balance, floor: floorNow() };
      days.push(current);
    }
    balance += net;
    current.net += net;
    current.balance = balance;
    if (!broken && balance <= floorNow()) broken = { rule: "drawdown", day };
    if (!broken && dailyLossMinor !== null && current.net <= -dailyLossMinor) broken = { rule: "daily_loss", day };
    if (drawdownKind === "intraday") high = Math.max(high, balance);
    current.floor = floorNow();
  }

  const last = days.at(-1);
  if (drawdownKind === "end_of_day" && last && last.day < today) high = Math.max(high, balance);
  const floor = floorNow();
  const profit = balance - sizeMinor;
  const todayNet = last?.day === today ? last.net : 0;
  const best = days.reduce<PropDay | null>((top, day) => (day.net > 0 && day.net > (top?.net ?? 0) ? day : top), null);
  const share = best && profit > 0 ? (best.net / profit) * 100 : null;
  const consistency = consistencyPercent === null ? null : {
    limit: consistencyPercent,
    best: best && { day: best.day, net: best.net },
    share: share === null ? null : Math.round(share * 10) / 10,
    kept: share !== null && share <= consistencyPercent,
    profitNeeded: best && Math.ceil((best.net * 100) / consistencyPercent),
  };
  const made = targetMinor !== null && profit >= targetMinor;
  return {
    balance,
    profit,
    today: todayNet,
    target: targetMinor === null ? null : { goal: targetMinor, left: Math.max(0, targetMinor - profit), part: Math.min(1, Math.max(0, profit / targetMinor)) },
    daily: dailyLossMinor === null ? null : { limit: dailyLossMinor, left: Math.max(0, dailyLossMinor + todayNet) },
    drawdown: { floor, left: Math.max(0, balance - floor) },
    daysTraded: days.length,
    consistency,
    broken,
    reached: made && !broken && (consistency === null || consistency.kept),
    days,
  };
}

/** What can still be lost today, and the rule that would be broken first. */
export function roomToday({ daily, drawdown }: Pick<PropStatus, "daily" | "drawdown">): { left: number; rule: BrokenRule } {
  return daily && daily.left <= drawdown.left ? { left: daily.left, rule: "daily_loss" } : { left: drawdown.left, rule: "drawdown" };
}

export const RULE_LABELS: Record<BrokenRule, string> = { daily_loss: "daily loss limit", drawdown: "drawdown floor" };

/** "$1,000" or "$412.50": cents only when there are any. */
export function shortMoney(minor: number, currency: string): string {
  return formatMoney(minor, currency).replace(/\.00$/, "");
}
