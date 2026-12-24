// Practice accounts: a firm's rules played with paper trades. What an account says always follows from its trades
// and its attempt's rules; only a stage that something came after keeps the result it had.
import { createHash } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { practiceAttempts, practicePayouts, practiceRuleSets, practiceStages, trades, tradingAccounts, type PracticeAttempt, type PracticePayout, type PracticeStage, type Trade } from "@/db/schema";
import { dublinParts } from "@/lib/day";
import { dailyRate, type PositionSizing } from "@/lib/position-size";
import { cannotCheck, contradictions, openQuestions, practiceRules, rulesInWords, stageName, stageRules, type PracticeRules, type StageRules } from "@/lib/practice-rules";
import { afterFullStop, attemptFees, dayWindow, lossesLeft, payoutQuote, replayStage, type Break, type EnginePayout, type EngineTrade, type FeeLine, type NotCounted, type PayoutQuote, type StageStatus, type StopEffect } from "@/lib/prop-engine";
import { isTradingDay, propDay, roomToday } from "@/lib/prop-firm";
import { lossAtStop, moneyAt } from "@/lib/trade-money";
import { newsCurrencies } from "@/lib/news";
import { DIRECTIONS, minorToDecimal, netMinor, tradeName } from "@/lib/trading";
import { invalid, notFound, parseInput, ServiceError } from "./errors";
import { storedRates } from "./fx-rates";
import { storedNews } from "./news";
import { getTradingAccount, savePropRules } from "./prop-firms";
import { currentPositionSizing } from "./settings";
import { instant, money, name } from "./trading-shared";
import { id } from "./validation";

type AccountRow = typeof tradingAccounts.$inferSelect;

/** A result counts when the trade closes. Without an exit time, its entry is the closest there is. */
const closedAt = sql<number>`coalesce(${trades.exitAt}, ${trades.entryAt})`;

function requirePractice(accountId: number): AccountRow {
  const row = getDb().select().from(tradingAccounts).where(eq(tradingAccounts.id, accountId)).get();
  if (!row) throw notFound("Unknown trading account.");
  if (!row.practice) throw invalid("That isn’t a practice account.");
  return row;
}

const clockOf = ({ day }: PracticeRules) => ({ startsAt: day.startsAt!, timeZone: day.timeZone! });
const firmDay = (at: number, rules: PracticeRules) => propDay(new Date(at), clockOf(rules).startsAt, clockOf(rules).timeZone);

// Reading ---------------------------------------------------------------------------------------------------------

/** The account's paper trades that closed in a stretch of time, in the order they closed. unfinished: closed or open, without a result. */
function tradesBetween(accountId: number, from: Date, to: Date | null): { closed: Trade[]; unfinished: number } {
  const rows = getDb()
    .select()
    .from(trades)
    .where(and(eq(trades.accountId, accountId), eq(trades.kind, "paper"), isNull(trades.deletedAt), gte(closedAt, from.getTime()), to ? lt(closedAt, to.getTime()) : undefined))
    .orderBy(asc(closedAt), asc(trades.id))
    .all();
  const closed = rows.filter((row) => row.pnlMinor !== null);
  return { closed, unfinished: rows.length - closed.length };
}

function engineTrade(row: Trade, rules: PracticeRules): EngineTrade {
  const at = (row.exitAt ?? row.entryAt).getTime();
  const entryAt = row.entryTimeKnown && row.exitAt ? row.entryAt.getTime() : null;
  const known = { rates: storedRates() };
  return {
    id: row.id,
    at,
    day: firmDay(at, rules),
    entryAt,
    openDay: entryAt === null ? null : firmDay(entryAt, rules),
    net: netMinor(row.pnlMinor, row.feesMinor)!,
    worst: row.worstPrice === null ? null : moneyAt(row, row.worstPrice, known),
    best: row.bestPrice === null ? null : moneyAt(row, row.bestPrice, known),
    size: row.size === null ? null : Number(row.size),
    hasStop: row.stopPrice !== null,
    risk: lossAtStop(row, known),
    news: row.nearNews?.map((event) => Date.parse(event.at)) ?? null,
  };
}

const payoutsOf = (stageId: number): PracticePayout[] => getDb().select().from(practicePayouts).where(eq(practicePayouts.stageId, stageId)).orderBy(asc(practicePayouts.at), asc(practicePayouts.id)).all();

type Run = { rules: StageRules; status: StageStatus; unfinished: number; payouts: PracticePayout[] };

/** A stage worked out from its trades. until: only what closed before then, as it was at that moment. */
function runStage(attempt: PracticeAttempt, stage: PracticeStage, now: Date, until?: { at: number; tradeId: number; with: boolean }): Run {
  const { closed, unfinished } = tradesBetween(attempt.accountId, stage.startedAt, stage.closedAt);
  const played = until ? closed.filter((row) => {
    const at = (row.exitAt ?? row.entryAt).getTime();
    return row.id === until.tradeId ? until.with : at < until.at || (at === until.at && row.id < until.tradeId);
  }) : closed;
  const rules = stageRules(attempt.rules, stage.stage);
  const payouts = payoutsOf(stage.id).filter((one) => !until || one.at.getTime() <= until.at);
  const status = replayStage({
    rules,
    startDay: firmDay(stage.startedAt.getTime(), attempt.rules),
    today: firmDay(until?.at ?? (stage.closedAt ?? now).getTime(), attempt.rules),
    trades: played.map((row) => engineTrade(row, attempt.rules)),
    payouts: payouts.map((one): EnginePayout => ({ id: one.id, at: one.at.getTime(), day: firmDay(one.at.getTime(), attempt.rules), amount: one.amountMinor })),
    day: clockOf(attempt.rules),
  });
  return { rules, status, unfinished, payouts };
}

/** The moment a stage was over: a pass, a failure, or null while it runs. */
function overAt(status: StageStatus, attempt: PracticeAttempt): number | null {
  if (status.passed) return status.passed.at;
  if (!status.ended) return null;
  const { tradeId, day } = status.ended;
  if (tradeId === null) return dayWindow(day, clockOf(attempt.rules).startsAt, clockOf(attempt.rules).timeZone).from;
  const row = getDb().select({ exitAt: trades.exitAt, entryAt: trades.entryAt }).from(trades).where(eq(trades.id, tradeId)).get()!;
  return (row.exitAt ?? row.entryAt).getTime();
}

/** What a stage's result was made of, to notice when one of its trades changes afterwards. */
function keyOf(attempt: PracticeAttempt, stage: PracticeStage, end: number): string {
  const { closed } = tradesBetween(attempt.accountId, stage.startedAt, new Date(end + 1));
  const facts = closed.map((row) => {
    const { id: tradeId, at, entryAt, net, worst, best, size, hasStop } = engineTrade(row, attempt.rules);
    return [tradeId, at, entryAt, net, worst, best, size, hasStop];
  });
  return createHash("sha256").update(JSON.stringify(facts)).digest("hex");
}

const stagesOf = (attemptId: number): PracticeStage[] => getDb().select().from(practiceStages).where(eq(practiceStages.attemptId, attemptId)).orderBy(asc(practiceStages.stage)).all();
const attemptsFor = (accountId: number): PracticeAttempt[] => getDb().select().from(practiceAttempts).where(eq(practiceAttempts.accountId, accountId)).orderBy(desc(practiceAttempts.number)).all();

export type AttemptState = "running" | "paused" | "passed" | "failed" | "stopped";

export type StageView = {
  stage: number;
  name: string;
  startedAt: string;
  status: StageStatus;
  /** A trade of it changed after it was closed, so today's trades would give something else. */
  changed: boolean;
};

export type AttemptView = {
  id: number;
  number: number;
  version: number;
  state: AttemptState;
  startedAt: string;
  /** ISO: failed, stopped, or passed with nothing after it. */
  endedAt: string | null;
  /** Where it is, or was when it ended. */
  stage: StageView;
  stages: StageView[];
  /** Days with a trade, over all its stages. */
  days: number;
  /** What ended it, and the trade that did it. */
  ended: (Break & { trade: { id: number; name: string } | null }) | null;
  fees: FeeLine[];
  paid: number;
  received: number;
};

function readAttempt(attempt: PracticeAttempt, first: boolean, now: Date): { view: AttemptView; run: Run; stage: PracticeStage; over: number | null } {
  const stages = stagesOf(attempt.id);
  const read = stages.map((stage) => {
    const run = runStage(attempt, stage, now);
    const status = stage.outcome ?? run.status;
    const end = overAt(status, attempt) ?? stage.closedAt?.getTime() ?? null;
    const changed = stage.outcome !== null && end !== null && keyOf(attempt, stage, end) !== stage.tradesKey;
    return { stage, run: { ...run, status }, end, view: { stage: stage.stage, name: stageName(attempt.rules, stage.stage), startedAt: stage.startedAt.toISOString(), status, changed } };
  });
  const last = read.at(-1)!;
  const { status } = last.view;
  const state: AttemptState = attempt.stoppedAt && status.state !== "failed" ? "stopped" : status.state;
  const isLast = last.stage.stage === attempt.rules.stages.length - 1;
  const endsAt = state === "failed" || (state === "passed" && isLast) ? last.end : state === "stopped" ? attempt.stoppedAt!.getTime() : null;

  const funded = read.find(({ stage }) => attempt.rules.stages[stage.stage].kind === "funded");
  const evaluations = read.filter((one) => one !== funded);
  const day = (at: number) => firmDay(at, attempt.rules);
  const lastEvaluation = evaluations.at(-1);
  const evaluatedTo = lastEvaluation ? (lastEvaluation.end ?? now.getTime()) : null;
  const payouts = read.flatMap(({ run }) => run.payouts);
  const fees = attemptFees(attempt.rules.fees, {
    first,
    startedOn: day(attempt.startedAt.getTime()),
    evaluatedTo: evaluatedTo === null ? null : day(evaluatedTo),
    fundedOn: funded ? day(funded.stage.startedAt.getTime()) : null,
    firstPayoutOn: payouts[0] ? day(payouts[0].at.getTime()) : null,
  });
  const broken = status.ended;
  const trade = broken?.tradeId ? getDb().select().from(trades).where(eq(trades.id, broken.tradeId)).get() : undefined;
  return {
    run: last.run,
    stage: last.stage,
    over: last.end,
    view: {
      id: attempt.id,
      number: attempt.number,
      version: attempt.version,
      state,
      startedAt: attempt.startedAt.toISOString(),
      endedAt: endsAt === null ? null : new Date(endsAt).toISOString(),
      stage: last.view,
      stages: read.map(({ view }) => view),
      days: read.reduce((sum, { view }) => sum + view.status.daysTraded, 0),
      ended: broken && { ...broken, trade: trade ? { id: trade.id, name: tradeName(trade, "Trade") } : null },
      fees,
      paid: fees.reduce((sum, line) => sum + line.amount, 0),
      received: payouts.reduce((sum, one) => sum + one.receivedMinor, 0),
    },
  };
}

export type FullStop = {
  /** What one full loss is, from the risk set in position size. */
  risk: number;
  /** How many fit before today's limit, and before the floor. */
  today: number;
  floor: number;
};

export type PracticeAccount = {
  id: number;
  name: string;
  currency: string;
  source: "futures" | "forex";
  archived: boolean;
  practice: true;
  firm: string;
  /** The firm's day now. */
  today: string;
  attempt: AttemptView;
  /** The running stage's rules, and the whole set as this attempt has them. */
  stage: StageRules;
  rules: PracticeRules;
  /** The rules the next attempt gets, when they were changed since. */
  newer: { version: number; rules: PracticeRules } | null;
  /** What still can be lost before a rule stops the day. */
  room: { left: number; rule: "daily_loss" | "drawdown" };
  stops: FullStop | null;
  payout: PayoutQuote | null;
  /** The stage that comes next once this one is passed. */
  next: { stage: number; name: string } | null;
  /** What starting again costs. */
  again: number;
  /** ISO: when trading goes on after a pause. */
  pausedUntil: string | null;
  unfinished: number;
};

/** The risk he set in position size, in this account's money. */
function riskIn(currency: string, balance: number, sizing: PositionSizing): number | null {
  if (sizing.riskIn === "percent") return Math.round((balance * Number(sizing.risk)) / 100);
  const rate = sizing.currency === currency ? 1 : dailyRate(sizing.currency, currency, storedRates());
  return rate === null ? null : Math.round(Number(sizing.risk) * rate * 100);
}

function readAccount(account: AccountRow, now: Date): PracticeAccount {
  const [latest, before] = attemptsFor(account.id);
  const newest = getDb().select().from(practiceRuleSets).where(eq(practiceRuleSets.accountId, account.id)).orderBy(desc(practiceRuleSets.version)).get()!;
  const { view, run, stage } = readAttempt(latest, before === undefined, now);
  const { status } = run;
  const { rules } = latest;
  const over = view.state === "failed" || view.state === "stopped" || view.state === "passed";
  const room = over || status.pause ? { left: 0, rule: roomToday(status).rule } : roomToday(status);
  const risk = riskIn(account.currency, status.balance, currentPositionSizing());
  const nextStage = stage.stage + 1;
  const start = attemptFees(newest.rules.fees, { first: false, startedOn: view.stage.startedAt.slice(0, 10), evaluatedTo: view.stage.startedAt.slice(0, 10), fundedOn: null, firstPayoutOn: null });
  return {
    id: account.id,
    name: account.name,
    currency: account.currency,
    source: account.source,
    archived: account.archived,
    practice: true,
    firm: rules.firm,
    today: firmDay(now.getTime(), rules),
    attempt: view,
    stage: run.rules,
    rules,
    newer: newest.version === latest.version ? null : { version: newest.version, rules: newest.rules },
    room,
    stops: over || risk === null || risk <= 0 ? null : { risk, today: lossesLeft(room.left, risk), floor: lossesLeft(status.drawdown.left, risk) },
    payout: over ? null : payoutQuote(run.rules, status),
    next: view.state === "passed" && nextStage < rules.stages.length ? { stage: nextStage, name: stageName(rules, nextStage) } : null,
    again: start.reduce((sum, line) => sum + line.amount, 0),
    pausedUntil: status.pause && !over ? new Date(dayWindow(status.pause.day, clockOf(rules).startsAt, clockOf(rules).timeZone).to).toISOString() : null,
    unfinished: run.unfinished,
  };
}

export const getPracticeAccount = (accountId: number, now = new Date()): PracticeAccount => readAccount(requirePractice(accountId), now);

/** The practice accounts, the one with the latest attempt first. Archived ones are left out. */
export function listPracticeAccounts(now = new Date()): PracticeAccount[] {
  return getDb()
    .select({ account: tradingAccounts })
    .from(tradingAccounts)
    .innerJoin(practiceAttempts, eq(practiceAttempts.accountId, tradingAccounts.id))
    .where(and(eq(tradingAccounts.practice, true), eq(tradingAccounts.archived, false)))
    .groupBy(tradingAccounts.id)
    .orderBy(desc(sql`max(${practiceAttempts.startedAt})`), desc(tradingAccounts.id))
    .all()
    .map(({ account }) => readAccount(account, now));
}

const isOver = ({ attempt }: PracticeAccount) => attempt.endedAt !== null;

/** The account a new paper trade goes to unless he says otherwise: the latest attempt of its market that isn't over. */
export function activePracticeId(source: "futures" | "forex"): number | null {
  return listPracticeAccounts().find((account) => account.source === source && !isOver(account))?.id ?? null;
}

/** For the cockpit, in Paper mode: attempts still going, on the days they can be traded. */
export function practiceToday(now = new Date()): PracticeAccount[] {
  return listPracticeAccounts(now).filter((account) => !isOver(account) && isTradingDay(account.today));
}

export type AttemptList = {
  attempts: AttemptView[];
  paid: number;
  received: number;
  /** Evaluations that ended with a pass, once there are enough attempts to say anything. */
  passRate: number | null;
};

/** Below this a pass rate is luck. */
const RATE_FROM = 10;

export function listAttempts(accountId: number, now = new Date()): AttemptList {
  requirePractice(accountId);
  const all = attemptsFor(accountId);
  const attempts = all.map((attempt, i) => readAttempt(attempt, i === all.length - 1, now).view);
  const passed = attempts.filter((one) => {
    const evaluations = all.find((attempt) => attempt.id === one.id)!.rules.stages.filter((stage) => stage.kind === "evaluation").length;
    return evaluations > 0 && one.stages.filter((stage) => stage.status.passed).length === evaluations;
  });
  const decided = attempts.filter((one) => one.endedAt !== null || passed.includes(one)).length;
  return {
    attempts,
    paid: attempts.reduce((sum, one) => sum + one.paid, 0),
    received: attempts.reduce((sum, one) => sum + one.received, 0),
    passRate: decided < RATE_FROM ? null : Math.round((passed.length / decided) * 100),
  };
}

/** Trades of a practice account that its attempts leave out, and why. "before": from before the first one. */
export function notCountedIn(accountIds: number[], now = new Date()): Map<number, NotCounted["why"]> {
  const left = new Map<number, NotCounted["why"]>();
  if (accountIds.length === 0) return left;
  const practice = getDb().select({ id: tradingAccounts.id }).from(tradingAccounts).where(and(inArray(tradingAccounts.id, accountIds), eq(tradingAccounts.practice, true))).all();
  for (const { id: accountId } of practice) {
    for (const attempt of attemptsFor(accountId)) {
      for (const stage of stagesOf(attempt.id)) {
        const { status } = runStage(attempt, stage, now);
        for (const one of (stage.outcome ?? status).notCounted) left.set(one.id, one.why);
      }
      // Stopped: what closed after it, until the next attempt.
      if (attempt.stoppedAt) {
        const next = getDb().select({ startedAt: practiceAttempts.startedAt }).from(practiceAttempts).where(and(eq(practiceAttempts.accountId, accountId), eq(practiceAttempts.number, attempt.number + 1))).get();
        for (const row of tradesBetween(accountId, attempt.stoppedAt, next?.startedAt ?? null).closed) left.set(row.id, "ended");
      }
    }
  }
  return left;
}

/** Whether the rules it is played by look at open profit and loss. */
export function seesOpenProfit(accountId: number): boolean {
  const [attempt] = attemptsFor(accountId);
  return attempt.rules.stages.some(({ maxLoss, dailyLoss }) => maxLoss.measures === "open" || dailyLoss?.measures === "open");
}

// For reviews and before a trade --------------------------------------------------------------------------------------

export type PracticePoint = { balance: number; leftToday: number; leftToFloor: number; state: StageStatus["state"] };
export type PracticeMoment = { account: { id: number; name: string; currency: string }; stage: string; before: PracticePoint; after: PracticePoint; broke: Break[] };

function pointOf(status: StageStatus): PracticePoint {
  const stopped = status.state === "failed" || status.pause !== null;
  return { balance: status.balance, leftToday: stopped ? 0 : roomToday(status).left, leftToFloor: status.drawdown.left, state: status.state };
}

/** The account just before the first of these trades closed and just after the last one did. Null when they aren't in an attempt. */
function momentOf(first: Trade, last: Trade): PracticeMoment | null {
  if (first.accountId === null || first.pnlMinor === null || last.pnlMinor === null) return null;
  const account = getDb().select().from(tradingAccounts).where(and(eq(tradingAccounts.id, first.accountId), eq(tradingAccounts.practice, true))).get();
  if (!account) return null;
  const at = (row: Trade) => (row.exitAt ?? row.entryAt).getTime();
  for (const attempt of attemptsFor(account.id)) {
    const stage = stagesOf(attempt.id).findLast((one) => one.startedAt.getTime() <= at(first) && (one.closedAt === null || at(first) < one.closedAt.getTime()));
    if (!stage) continue;
    const seen = (row: Trade, included: boolean) => runStage(attempt, stage, new Date(), { at: at(row), tradeId: row.id, with: included }).status;
    const after = seen(last, true);
    if (after.notCounted.some((one) => one.id === first.id)) return null;
    const known = seen(first, false).breaks.length;
    return { account: { id: account.id, name: account.name, currency: account.currency }, stage: stageName(attempt.rules, stage.stage), before: pointOf(seen(first, false)), after: pointOf(after), broke: after.breaks.slice(known) };
  }
  return null;
}

export function practiceAround(tradeId: number): PracticeMoment | null {
  const row = getDb().select().from(trades).where(and(eq(trades.id, tradeId), isNull(trades.deletedAt))).get();
  return row ? momentOf(row, row) : null;
}

/** For the review of a day: every practice account it traded. */
export function practiceOver(tradeIds: number[]): PracticeMoment[] {
  if (tradeIds.length === 0) return [];
  const rows = getDb().select().from(trades).where(and(inArray(trades.id, tradeIds), eq(trades.kind, "paper"), isNull(trades.deletedAt))).orderBy(asc(closedAt), asc(trades.id)).all().filter((row) => row.pnlMinor !== null && row.accountId !== null);
  return [...new Set(rows.map((row) => row.accountId))].flatMap((accountId) => {
    const own = rows.filter((row) => row.accountId === accountId);
    return momentOf(own[0], own.at(-1)!) ?? [];
  });
}

/** What a full stop of this much would do to the account a new trade would go to. */
export function stopEffect(risk: number, currency: string, source: "futures" | "forex"): { account: string; effect: StopEffect } | null {
  const accountId = activePracticeId(source);
  if (accountId === null) return null;
  const account = getPracticeAccount(accountId);
  const rate = currency === account.currency ? 1 : dailyRate(currency, account.currency, storedRates());
  if (rate === null || account.attempt.state !== "running") return null;
  return { account: account.name, effect: afterFullStop(account.attempt.stage.status, account.stage, Math.round(risk * rate)) };
}

export const checkInput = z.strictObject({
  accountId: id,
  instrument: z.string().trim().max(40),
  direction: z.enum(DIRECTIONS).nullable(),
  entryPrice: z.string().max(20).nullable(),
  stopPrice: z.string().max(20).nullable(),
  size: z.string().max(20).nullable(),
});

export type TradeCheck = {
  currency: string;
  /** What the stop would lose, and what that would do. Null without the prices and the size. */
  stop: { risk: number; effect: StopEffect } | null;
  /** ISO: the account is paused until then. */
  pausedUntil: string | null;
  /** The most contracts or lots, when this is more. */
  mostSize: number | null;
  /** The most a trade may risk, when this is more. */
  mostRisk: number | null;
  /** High impact news his firm wouldn't let him trade through now. */
  news: { title: string; time: string } | null;
};

/** Before a trade is taken: what it would do to its practice account. It warns and never holds anything back. Null for any other account. */
export function checkTrade(input: z.input<typeof checkInput>, now = new Date()): TradeCheck | null {
  const { accountId, instrument, direction, entryPrice, stopPrice, size } = parseInput(checkInput, input);
  const row = getDb().select().from(tradingAccounts).where(eq(tradingAccounts.id, accountId)).get();
  if (!row?.practice) return null;
  const { attempt, stage, currency, source, pausedUntil } = readAccount(row, now);
  const { status } = attempt.stage;
  if (attempt.state !== "running" && attempt.state !== "paused") return null;
  const risk = lossAtStop({ source, instrument, direction, entryPrice, stopPrice, size, currency }, { rates: storedRates() });
  const rule = stage.news;
  const currencies = rule ? newsCurrencies({ source, instrument }) : [];
  const news = rule && storedNews().events.find((event) => {
    const away = now.getTime() - Date.parse(event.at);
    return event.impact === "high" && event.time !== null && currencies.includes(event.currency) && away >= -rule.before * 60_000 && away <= rule.after * 60_000;
  });
  return {
    currency,
    stop: risk === null || risk === 0 || pausedUntil ? null : { risk, effect: afterFullStop(status, stage, risk) },
    pausedUntil,
    mostSize: status.sizeNow !== null && size !== null && Number(size) > status.sizeNow ? status.sizeNow : null,
    mostRisk: stage.risk && risk !== null && risk > stage.risk.most ? stage.risk.most : null,
    news: news ? { title: news.title, time: news.time! } : null,
  };
}

// Setting up and going on ------------------------------------------------------------------------------------------------

export type RulesReview = {
  words: ReturnType<typeof rulesInWords>;
  /** Questions to answer before it can be saved. */
  missing: string[];
  contradictions: string[];
  cannotCheck: string[];
};

export function reviewRules(rules: PracticeRules): RulesReview {
  return { words: rulesInWords(rules), missing: openQuestions(rules), contradictions: contradictions(rules), cannotCheck: cannotCheck(rules) };
}

function requireWhole(rules: PracticeRules): void {
  const { missing, contradictions: wrong } = reviewRules(rules);
  if (wrong.length > 0) throw invalid(`These rules can’t all be true. ${wrong.join(" ")}`);
  if (missing.length > 0) throw invalid(`Some rules are missing. ${missing.join(" ")}`);
}

const from = instant("The start").optional().describe("Count trades that closed from this moment on. YYYY-MM-DD HH:MM in Dublin time, or ISO. Default: now. Only when Egor wants an earlier start.");

export const setupInput = z.strictObject({
  rules: practiceRules,
  from,
  commit: z.boolean().default(false).describe("false: save nothing, and return the rules in plain words with what is missing. true: create the account and start the first attempt. Only after Egor has said yes to the plain words."),
});

function requireStart(at: Date | undefined, after: number | null): Date {
  const start = at ?? new Date();
  if (start.getTime() > Date.now()) throw invalid("The start is in the future.");
  if (after !== null && start.getTime() <= after) throw invalid("That’s before the last one ended.");
  return start;
}

function beginAttempt(accountId: number, number: number, version: number, rules: PracticeRules, startedAt: Date): void {
  const attempt = getDb().insert(practiceAttempts).values({ accountId, number, version, rules, startedAt }).returning({ id: practiceAttempts.id }).get();
  getDb().insert(practiceStages).values({ attemptId: attempt.id, stage: 0, startedAt }).run();
}

/** Creates the practice account from its rules and starts the first attempt. */
export function setupPractice({ rules, from: at }: Pick<z.output<typeof setupInput>, "rules" | "from">): PracticeAccount {
  requireWhole(rules);
  const db = getDb();
  const startedAt = requireStart(at, null);
  return db.transaction(() => {
    if (db.select({ id: tradingAccounts.id }).from(tradingAccounts).where(sql`lower(${tradingAccounts.name}) = lower(${rules.name})`).get()) throw new ServiceError("conflict", `There's already an account called “${rules.name}”.`);
    const account = db.insert(tradingAccounts).values({ name: rules.name, source: rules.market, currency: rules.currency, practice: true }).returning().get();
    db.insert(practiceRuleSets).values({ accountId: account.id, version: 1, rules }).run();
    beginAttempt(account.id, 1, 1, rules, startedAt);
    return getPracticeAccount(account.id);
  });
}

export const updateRulesInput = z.strictObject({
  id: id.describe("The practice account."),
  rules: practiceRules.describe("The whole set, not only what changed."),
  thisAttempt: z.boolean().default(false).describe("true: also fix a mistake in the attempt that is running now. false: they count from the next attempt."),
  commit: z.boolean().default(false).describe("false: save nothing, and return the rules in plain words with what is missing."),
});

export function updateRules({ id: accountId, rules, thisAttempt }: Omit<z.output<typeof updateRulesInput>, "commit">): PracticeAccount {
  requireWhole(rules);
  const db = getDb();
  return db.transaction(() => {
    const account = requirePractice(accountId);
    if (rules.market !== account.source || rules.currency !== account.currency) throw invalid("An account keeps its market and currency. Set up another one for these rules.");
    const taken = db.select({ id: tradingAccounts.id }).from(tradingAccounts).where(sql`lower(${tradingAccounts.name}) = lower(${rules.name})`).get();
    if (taken && taken.id !== accountId) throw new ServiceError("conflict", `There's already an account called “${rules.name}”.`);
    const newest = db.select().from(practiceRuleSets).where(eq(practiceRuleSets.accountId, accountId)).orderBy(desc(practiceRuleSets.version)).get()!;
    let { version } = newest;
    if (JSON.stringify(newest.rules) !== JSON.stringify(rules)) {
      version += 1;
      db.insert(practiceRuleSets).values({ accountId, version, rules }).run();
      db.update(tradingAccounts).set({ name: rules.name }).where(eq(tradingAccounts.id, accountId)).run();
    }
    if (thisAttempt) {
      const [attempt] = attemptsFor(accountId);
      const stages = stagesOf(attempt.id);
      if (attempt.stoppedAt) throw new ServiceError("conflict", "That attempt was stopped, so its rules stay as they were.");
      if (rules.stages.length < stages.length) throw invalid("This attempt is already in a stage these rules don’t have.");
      db.update(practiceAttempts).set({ rules, version }).where(eq(practiceAttempts.id, attempt.id)).run();
    }
    return getPracticeAccount(accountId);
  });
}

/** Keeps a stage's result as it is, now that something comes after it. */
function closeStage(attempt: PracticeAttempt, stage: PracticeStage, status: StageStatus, over: number | null, at: Date): void {
  getDb()
    .update(practiceStages)
    .set({ closedAt: at, outcome: status, tradesKey: keyOf(attempt, stage, over ?? at.getTime()) })
    .where(eq(practiceStages.id, stage.id))
    .run();
}

export const startInput = z.strictObject({
  id: id.describe("The practice account."),
  what: z.enum(["attempt", "next_stage"]).describe("attempt: start again from the first stage, after one that failed, was stopped or passed everything. next_stage: go on after a pass."),
  from,
});

export function startPractice({ id: accountId, what, from: at }: z.output<typeof startInput>): PracticeAccount {
  const db = getDb();
  return db.transaction(() => {
    requirePractice(accountId);
    const [attempt, before] = attemptsFor(accountId);
    const { view, stage, run, over } = readAttempt(attempt, before === undefined, new Date());
    const more = stage.stage + 1 < attempt.rules.stages.length;
    if (what === "next_stage") {
      if (view.state !== "passed" || !more) throw new ServiceError("conflict", view.state === "passed" ? "There’s no stage after this one." : "This stage isn’t passed yet.");
      const startedAt = requireStart(at, over);
      closeStage(attempt, stage, run.status, over, startedAt);
      db.insert(practiceStages).values({ attemptId: attempt.id, stage: stage.stage + 1, startedAt }).run();
    } else {
      if (view.endedAt === null) throw new ServiceError("conflict", view.state === "passed" ? "This attempt passed: start its next stage, or stop it first." : "This attempt is still running. Stop it first.");
      const startedAt = requireStart(at, Date.parse(view.endedAt));
      if (!stage.outcome) closeStage(attempt, stage, run.status, over, startedAt);
      else if (stage.closedAt! > startedAt) throw invalid("That’s before the last one ended.");
      const newest = db.select().from(practiceRuleSets).where(eq(practiceRuleSets.accountId, accountId)).orderBy(desc(practiceRuleSets.version)).get()!;
      beginAttempt(accountId, attempt.number + 1, newest.version, newest.rules, startedAt);
    }
    return getPracticeAccount(accountId);
  });
}

/** Egor ends an attempt himself. */
export function stopAttempt(accountId: number): PracticeAccount {
  return getDb().transaction(() => {
    requirePractice(accountId);
    const [attempt, before] = attemptsFor(accountId);
    const { view, stage, run, over } = readAttempt(attempt, before === undefined, new Date());
    if (view.endedAt !== null) throw new ServiceError("conflict", "This attempt is over already.");
    const now = new Date();
    closeStage(attempt, stage, run.status, over, now);
    getDb().update(practiceAttempts).set({ stoppedAt: now }).where(eq(practiceAttempts.id, attempt.id)).run();
    return getPracticeAccount(accountId);
  });
}

export const payoutInput = z.strictObject({
  id: id.describe("The practice account."),
  amount: money("The amount").optional().describe("What leaves the account, before the split. Default: the most that is allowed."),
  commit: z.boolean().default(false).describe("false: only show what it would do. true: take it, after Egor said yes."),
});

export type PayoutPreview = {
  quote: PayoutQuote;
  amount: number;
  received: number;
  /** The account afterwards. */
  balance: number;
  room: number;
  /** One full stop afterwards would end it. */
  tight: boolean;
};

function previewPayout(account: PracticeAccount, asked: number | undefined): PayoutPreview {
  const quote = account.payout;
  if (!quote) throw new ServiceError("conflict", "There are no payouts in this stage.");
  const amount = asked ?? quote.most;
  const balance = account.attempt.stage.status.balance - amount;
  const room = balance - quote.floorAfter;
  return { quote, amount, received: Math.floor((amount * quote.split) / 100), balance, room, tight: account.stops !== null && lossesLeft(room, account.stops.risk) === 0 };
}

/** Without commit it only says what a payout would do. */
export function practicePayout({ id: accountId, amount, commit }: z.output<typeof payoutInput>): { preview: PayoutPreview; account: PracticeAccount } {
  const account = getPracticeAccount(accountId);
  const preview = previewPayout(account, amount);
  if (!commit) return { preview, account };
  const { quote } = preview;
  if (quote.most === 0) throw new ServiceError("conflict", "Nothing can be paid out yet.");
  if (preview.amount > quote.most) throw invalid("That’s more than can be paid out now.");
  if (preview.amount < quote.least || preview.amount <= 0) throw invalid("That’s less than the smallest payout.");
  const [attempt] = attemptsFor(accountId);
  const stage = stagesOf(attempt.id).at(-1)!;
  getDb().insert(practicePayouts).values({ stageId: stage.id, at: new Date(), amountMinor: preview.amount, receivedMinor: preview.received }).run();
  return { preview, account: getPracticeAccount(accountId) };
}

/** Before its trade is saved: the accounts it may go in. Practice takes paper only, and only paper goes in it by itself. */
export function accountFor(kind: "live" | "paper" | "backtest", source: "futures" | "forex", accountId: number | null | undefined): number | null {
  if (accountId === undefined) return kind === "paper" ? activePracticeId(source) : null;
  if (accountId !== null) requireKind(kind, accountId);
  return accountId;
}

export function requireKind(kind: "live" | "paper" | "backtest", accountId: number): void {
  const row = getDb().select({ practice: tradingAccounts.practice }).from(tradingAccounts).where(eq(tradingAccounts.id, accountId)).get();
  if (!row) throw notFound("Unknown trading account.");
  if (row.practice && kind !== "paper") throw invalid("A practice account only takes paper trades.");
}

export const copyInput = z.strictObject({ id, stage: z.number().int().min(0), accountId: id.nullable(), name: name.optional() });

/** Puts one stage's rules on a real account, once he has bought it: an existing one, or a new one with this name. */
export function copyToReal(input: z.input<typeof copyInput>): { accountId: number } {
  const { id: practiceId, stage: index, accountId, name: newName } = parseInput(copyInput, input);
  const { rules, source, currency } = getPracticeAccount(practiceId);
  if (!rules.stages[index]) throw invalid("Unknown stage.");
  const { kind, start, target, maxLoss, dailyLoss, bestDay } = stageRules(rules, index);
  if (dailyLoss?.percentOfOpen) throw invalid("The daily loss is a share of each day’s opening balance, which a real account can’t have here yet.");
  const db = getDb();
  return db.transaction(() => {
    let to = accountId;
    if (to === null) {
      if (!newName) throw invalid("Give the account a name.");
      if (db.select({ id: tradingAccounts.id }).from(tradingAccounts).where(sql`lower(${tradingAccounts.name}) = lower(${newName})`).get()) throw new ServiceError("conflict", `There's already an account called “${newName}”.`);
      to = db.insert(tradingAccounts).values({ name: newName, source, currency }).returning({ id: tradingAccounts.id }).get().id;
    }
    const account = getTradingAccount(to);
    if (account.currency !== currency || account.source !== source) throw invalid("That account is in another market or currency.");
    const decimal = (minor: number | null) => (minor === null ? null : minorToDecimal(minor, currency));
    const now = new Date();
    // A real account's day is kept in Dublin time.
    const { startsAt, timeZone } = clockOf(rules);
    const begins = dublinParts(new Date(dayWindow(firmDay(now.getTime(), rules), startsAt, timeZone).from));
    savePropRules(to, {
      firm: rules.firm,
      stage: kind,
      size: decimal(start)!,
      target: decimal(target),
      dailyLoss: dailyLoss && decimal(dailyLoss.limit),
      drawdown: decimal(maxLoss.limit)!,
      drawdownKind: ({ fixed: "static", end_of_day: "end_of_day", every_high: "intraday" } as const)[maxLoss.floor],
      floorStops: decimal(maxLoss.stopsAt),
      consistencyPercent: bestDay && Math.round(bestDay.percent),
      payoutDates: [],
      startedOn: firmDay(now.getTime(), rules),
      dayStartsAt: `${String(begins.hour).padStart(2, "0")}:${String(begins.minute).padStart(2, "0")}`,
    });
    return { accountId: to };
  });
}
