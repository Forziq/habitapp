// Prop firm accounts (§6): the firm's rules for a trading account, and where the account stands by its trades.
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { propAccounts, trades, tradingAccounts, type PropAccountRow } from "@/db/schema";
import { DRAWDOWN_KINDS, isTradingDay, propDay, propStatus, PROP_STAGES, roomToday, type PropRules, type PropStage, type PropStatus } from "@/lib/prop-firm";
import { netMinor } from "@/lib/trading";
import { invalid, notFound, parseInput } from "./errors";
import { fullStops, type FullStops } from "./risk";
import { money, name } from "./trading-shared";
import { calendarDate, id, timeOfDay } from "./validation";

const above0 = (what: string) => money(what).refine((minor) => minor > 0, `${what} must be above 0.`);

export const propInput = z.strictObject({
  firm: name,
  stage: z.enum(PROP_STAGES),
  size: above0("The account size"),
  target: above0("The profit target").nullable(),
  dailyLoss: above0("The daily loss limit").nullable(),
  drawdown: above0("The drawdown"),
  drawdownKind: z.enum(DRAWDOWN_KINDS),
  floorStops: above0("The balance where the floor stops").nullable(),
  consistencyPercent: z.number("Consistency isn't a number.").int("Use a whole percentage.").min(1, "Use a percentage from 1 to 100.").max(100, "Use a percentage from 1 to 100.").nullable(),
  payoutDates: z.array(calendarDate).max(24, "Add at most 24 payout dates."),
  startedOn: calendarDate,
  dayStartsAt: timeOfDay,
});
export type PropInput = z.input<typeof propInput>;

type AccountName = { id: number; name: string; currency: string };

export type PropAccount = AccountName & {
  source: "futures" | "forex";
  firm: string;
  stage: PropStage;
  rules: PropRules;
  payoutDates: string[];
  /** The first payout date that hasn't passed. */
  nextPayout: string | null;
  startedOn: string;
  dayStartsAt: string;
  /** The firm's day now, which can already be tomorrow's. */
  today: string;
  status: PropStatus;
  /** How many full losses fit before today's limit, and before the floor. Null when the risk of a trade isn't known. */
  stops: FullStops | null;
  /** Its trades without a result yet: open, or not filled in. The figures leave them out. */
  unfinished: number;
};

function rulesOf(row: PropAccountRow): PropRules {
  const { sizeMinor, targetMinor, dailyLossMinor, drawdownMinor, drawdownKind, floorStopsMinor, consistencyPercent } = row;
  return { sizeMinor, targetMinor, dailyLossMinor, drawdownMinor, drawdownKind, floorStopsMinor, consistencyPercent };
}

function toAccount(account: AccountName & Pick<PropAccount, "source">, row: PropAccountRow, now: Date): PropAccount {
  const today = propDay(now, row.dayStartsAt);
  // Real accounts take live trades; paper goes to practice accounts. A result counts when the trade closes. Without an exit time, its entry is the closest there is.
  const closedAt = sql<number>`coalesce(${trades.exitAt}, ${trades.entryAt})`;
  const counted = getDb()
    .select({ at: closedAt, pnlMinor: trades.pnlMinor, feesMinor: trades.feesMinor })
    .from(trades)
    .where(and(eq(trades.accountId, account.id), isNull(trades.deletedAt), eq(trades.kind, "live")))
    .orderBy(asc(closedAt), asc(trades.id))
    .all()
    .map((trade) => ({ day: propDay(new Date(trade.at), row.dayStartsAt), net: netMinor(trade.pnlMinor, trade.feesMinor) }))
    .filter((trade) => trade.day >= row.startedOn);
  const closed = counted.flatMap(({ day, net }) => (net === null ? [] : [{ day, net }]));
  const status = propStatus(rulesOf(row), closed, today);
  return {
    ...account,
    firm: row.firm,
    stage: row.stage,
    rules: rulesOf(row),
    payoutDates: row.payoutDates,
    nextPayout: row.payoutDates.find((date) => date >= today) ?? null,
    startedOn: row.startedOn,
    dayStartsAt: row.dayStartsAt,
    today,
    status,
    stops: fullStops({ currency: account.currency, balance: status.balance, today: roomToday(status).left, floor: status.drawdown.left }),
    unfinished: counted.length - closed.length,
  };
}

const accountColumns = { id: tradingAccounts.id, name: tradingAccounts.name, currency: tradingAccounts.currency, source: tradingAccounts.source };

/** The accounts with a firm's rules, by name. Archived ones are left out. */
export function listPropAccounts(now = new Date()): PropAccount[] {
  return getDb()
    .select({ account: accountColumns, row: propAccounts })
    .from(propAccounts)
    .innerJoin(tradingAccounts, eq(tradingAccounts.id, propAccounts.accountId))
    .where(and(isNull(propAccounts.deletedAt), eq(tradingAccounts.archived, false)))
    .orderBy(asc(tradingAccounts.name))
    .all()
    .map(({ account, row }) => toAccount(account, row, now));
}

export type AccountDetail = AccountName & { source: "futures" | "forex"; archived: boolean; practice: boolean; prop: PropAccount | null };

export function getTradingAccount(accountId: number, now = new Date()): AccountDetail {
  const found = getDb()
    .select({ account: accountColumns, archived: tradingAccounts.archived, practice: tradingAccounts.practice, row: propAccounts })
    .from(tradingAccounts)
    .leftJoin(propAccounts, and(eq(propAccounts.accountId, tradingAccounts.id), isNull(propAccounts.deletedAt)))
    .where(eq(tradingAccounts.id, accountId))
    .get();
  if (!found) throw notFound("Unknown trading account.");
  const { account, archived, practice, row } = found;
  return { ...account, archived, practice, prop: row && toAccount(account, row, now) };
}

/** Sets the firm's rules for an account, or replaces them. */
export function savePropRules(accountId: number, input: PropInput): void {
  if (getTradingAccount(parseInput(id, accountId)).practice) throw invalid("A practice account has its own rules.");
  const { size, target, dailyLoss, drawdown, floorStops, payoutDates, ...rest } = parseInput(propInput, input);
  if (drawdown >= size) throw invalid("The drawdown must be smaller than the account.");
  // A fixed floor doesn't move, so there's nothing to stop.
  const floorStopsMinor = rest.drawdownKind === "static" ? null : floorStops;
  if (floorStopsMinor !== null && floorStopsMinor < size - drawdown) throw invalid("The floor starts above that balance, so it can't stop there.");
  const values = {
    ...rest,
    sizeMinor: size,
    targetMinor: target,
    dailyLossMinor: dailyLoss,
    drawdownMinor: drawdown,
    floorStopsMinor,
    payoutDates: [...new Set(payoutDates)].sort(),
    updatedAt: new Date(),
    deletedAt: null,
  };
  getDb().insert(propAccounts).values({ accountId, ...values }).onConflictDoUpdate({ target: propAccounts.accountId, set: values }).run();
}

/** Takes the firm's rules off an account, or puts them back. Its trades stay. */
export function removePropRules(accountId: number, removed = true): void {
  const result = getDb()
    .update(propAccounts)
    .set({ deletedAt: removed ? new Date() : null })
    .where(eq(propAccounts.accountId, accountId))
    .run();
  if (result.changes === 0) throw notFound("That account has no firm's rules.");
}

/** For the cockpit: the accounts that can be traded today. None at the weekend, and none that has lost its account. */
export function propToday(now = new Date()): PropAccount[] {
  return listPropAccounts(now).filter(({ today, status }) => isTradingDay(today) && !(status.broken?.rule === "drawdown" && status.broken.day < today));
}
