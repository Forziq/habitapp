// One engine for every account with a firm's rules, real or practice: it replays a stage's closed trades in the
// order they closed and says where the account stands, what ended it and what is still in the way.
// Money is in minor units, after fees. A day is the firm's own.
import { addDays, daysBetween, weekdayIndex, zonedInstant } from "./day";
import type { BreakDoes, StageRules } from "./practice-rules";

export const RULE_KEYS = ["drawdown", "daily_loss", "size", "stop", "risk", "flat_by", "overnight", "weekend", "shortest", "news", "time_limit", "gap"] as const;
export type RuleKey = (typeof RULE_KEYS)[number];

export type EngineTrade = {
  id: number;
  /** The firm's day it closed on, and opened on when that's known. */
  day: string;
  openDay: string | null;
  /** When it closed and opened, in milliseconds. Times nobody knows can't break a rule. */
  at: number;
  entryAt: number | null;
  net: number;
  /** Open profit and loss at the worst and best price it reached. */
  worst: number | null;
  best: number | null;
  size: number | null;
  hasStop: boolean;
  /** What it would have lost at its stop. */
  risk: number | null;
  /** High impact news around it. null: the calendar of that week isn't known. */
  news: number[] | null;
};

export type EnginePayout = { id: number; day: string; at: number; amount: number };

export type StageDay = { day: string; net: number; balance: number; floor: number };

export type Break = {
  rule: RuleKey;
  does: BreakDoes;
  day: string;
  tradeId: number | null;
  /** How far past the limit, in minor units: only for money rules. 0: exactly on it. */
  over: number | null;
  /** It broke on open loss, at the trade's worst price. */
  openLoss: boolean;
};

export type Blocker =
  | { what: "days"; left: number }
  | { what: "winning_days"; left: number; profit: number }
  | { what: "best_day"; share: number; limit: number; profitNeeded: number };

export type NotCounted = { id: number; why: "paused" | "ended" | "passed" };

export type Consistency = { limit: number; best: { day: string; net: number } | null; share: number | null; kept: boolean; profitNeeded: number | null };

export type StageStatus = {
  state: "running" | "paused" | "passed" | "failed";
  start: number;
  balance: number;
  profit: number;
  /** The result of the firm's day now. */
  today: number;
  target: { goal: number; left: number; part: number } | null;
  daily: { limit: number; left: number } | null;
  drawdown: { floor: number; left: number };
  daysTraded: number;
  winningDays: { done: number; count: number; profit: number } | null;
  consistency: Consistency | null;
  days: StageDay[];
  /** Everything that was broken, warnings too, in order. */
  breaks: Break[];
  ended: Break | null;
  passed: { day: string; at: number; tradeId: number | null } | null;
  /** The rule that stops trading until the firm's next day. */
  pause: Break | null;
  /** What stands between a made target and passing. Empty before the target too when nothing would. */
  blockers: Blocker[];
  counted: number;
  notCounted: NotCounted[];
  /** Trades a rule about open profit and loss had to judge by their result. */
  unseen: number[];
  /** Two trades were open at once at some point. */
  overlapped: boolean;
  /** The most contracts or lots now. */
  sizeNow: number | null;
  payouts: number;
  /** Since the last payout: what the next one goes by. */
  cycle: { profit: number; days: number; winningDays: number; consistency: Consistency | null };
};

export type StageInput = {
  rules: StageRules;
  /** The firm's day the stage started on, for time limits. */
  startDay: string;
  /** The firm's day now. */
  today: string;
  /** In the order they closed. */
  trades: EngineTrade[];
  payouts?: EnginePayout[];
  /** When the firm's day starts, for a time to be flat by. */
  day?: { startsAt: string; timeZone: string };
  /** A real account: the firm says when it's over, so nothing stops the count here. */
  keepCounting?: boolean;
};

/** Best day against the whole profit, over the days given. */
function consistencyOf(percent: number, nets: Map<string, number>, profit: number): Consistency {
  let best: Consistency["best"] = null;
  for (const [day, net] of nets) if (net > (best?.net ?? 0)) best = { day, net };
  const share = best && profit > 0 ? (best.net / profit) * 100 : null;
  return {
    limit: percent,
    best,
    share: share === null ? null : Math.round(share * 10) / 10,
    kept: share !== null && share <= percent,
    profitNeeded: best && Math.ceil((best.net * 100) / percent),
  };
}

const winners = (nets: Map<string, number>, profit: number) => [...nets.values()].filter((net) => net >= profit).length;

export function replayStage({ rules, startDay, today, trades, payouts = [], day: firmDay, keepCounting = false }: StageInput): StageStatus {
  const { start, maxLoss, dailyLoss } = rules;
  const days: StageDay[] = [];
  const breaks: Break[] = [];
  const notCounted: NotCounted[] = [];
  const unseen: number[] = [];
  /** Results by day, of the whole stage and since the last payout. */
  const nets = new Map<string, number>();
  let cycle = new Map<string, number>();
  let balance = start;
  let high = start;
  let locked: number | null = null;
  let paidOut = 0;
  let taken = 0;
  let cycleStart = start;
  let current = startDay;
  /** The balance a day opened with, and the profit at the last end of day. */
  let opened = start;
  let lastTradeDay = startDay;
  let lastClose = -Infinity;
  let overlapped = false;
  let counted = 0;
  let ended: Break | null = null;
  let passed: StageStatus["passed"] = null;
  let pausedOn: Break | null = null;

  const floor = () => {
    if (locked !== null) return locked;
    if (maxLoss.floor === "fixed") return start - maxLoss.limit;
    const trailing = high - maxLoss.limit;
    return maxLoss.stopsAt === null ? trailing : Math.min(trailing, maxLoss.stopsAt);
  };
  const dailyLimit = () => (dailyLoss === null ? null : dailyLoss.percentOfOpen === null ? dailyLoss.limit : Math.round((opened * dailyLoss.percentOfOpen) / 100));
  const profit = () => balance + paidOut - start;
  const over = () => ended !== null || passed !== null;

  function broke(rule: RuleKey, onBreak: BreakDoes, day: string, tradeId: number | null, by: number | null = null, openLoss = false) {
    const one: Break = { rule, does: onBreak, day, tradeId, over: by, openLoss };
    breaks.push(one);
    if (keepCounting) return;
    if (onBreak === "end") ended ??= one;
    else if (onBreak === "pause") pausedOn ??= one;
  }

  /** Moves on to a later day: the old one ends, and rules about calendar days are looked at. */
  function moveTo(day: string) {
    if (day <= current) return;
    if (maxLoss.floor === "end_of_day") high = Math.max(high, balance);
    // Whole days without a trade, once they are over.
    if (rules.gap && !over() && daysBetween(lastTradeDay, day) > rules.gap.days + 1) broke("gap", rules.gap.onBreak, addDays(lastTradeDay, rules.gap.days + 2), null);
    if (rules.timeLimit && !over() && !breaks.some((one) => one.rule === "time_limit")) {
      const last = addDays(startDay, rules.timeLimit.days - 1);
      if (day > last) broke("time_limit", rules.timeLimit.onBreak, addDays(last, 1), null);
    }
    current = day;
    opened = balance;
    if (pausedOn && pausedOn.day < day) pausedOn = null;
  }

  function sizeAllowed(): number | null {
    if (!rules.size) return null;
    const from = rules.size.endOfDay ? opened - start + paidOut : profit();
    return rules.size.steps.findLast((step) => from >= step.profit)?.most ?? rules.size.most;
  }

  function blockersNow(): Blocker[] {
    const { tradingDays, winningDays, bestDay } = rules;
    const waiting: Blocker[] = [];
    if (tradingDays !== null && nets.size < tradingDays) waiting.push({ what: "days", left: tradingDays - nets.size });
    if (winningDays) {
      const left = winningDays.count - winners(nets, winningDays.profit);
      if (left > 0) waiting.push({ what: "winning_days", left, profit: winningDays.profit });
    }
    if (bestDay?.pass) {
      const { best, share, kept, profitNeeded } = consistencyOf(bestDay.percent, nets, profit());
      if (best && share !== null && !kept) waiting.push({ what: "best_day", share, limit: bestDay.percent, profitNeeded: profitNeeded! });
    }
    return waiting;
  }

  /** The rules about how a trade was taken. What isn't known about it can't break one. */
  function checkConduct(trade: EngineTrade) {
    const { size, stop, risk, flatBy, overnight, weekend, shortest, news } = rules;
    const say = (rule: RuleKey, onBreak: BreakDoes, by: number | null = null) => broke(rule, onBreak, trade.day, trade.id, by);
    const allowed = sizeAllowed();
    if (size && allowed !== null && trade.size !== null && trade.size > allowed) say("size", size.onBreak);
    if (stop && !trade.hasStop) say("stop", stop.onBreak);
    if (risk && trade.risk !== null && trade.risk > risk.most) say("risk", risk.onBreak, trade.risk - risk.most);
    if (trade.entryAt === null) return;
    const { entryAt, at, openDay } = trade;
    if (openDay !== null) {
      if (flatBy && firmDay && openWithin(openDay, trade.day, (day) => flatWindow(day, flatBy, firmDay), entryAt, at)) say("flat_by", flatBy.onBreak);
      if (overnight && openDay !== trade.day) say("overnight", overnight.onBreak);
      if (weekend && holdsWeekend(openDay, trade.day)) say("weekend", weekend.onBreak);
    }
    if (shortest && at - entryAt < shortest.seconds * 1000) say("shortest", shortest.onBreak);
    if (news && trade.news) {
      const near = trade.news.some((event) => {
        const [from, to] = [event - news.before * 60_000, event + news.after * 60_000];
        const inside = (moment: number) => moment >= from && moment <= to;
        return news.holding ? entryAt <= to && at >= from : inside(entryAt) || inside(at);
      });
      if (near) say("news", news.onBreak);
    }
  }

  function take(trade: EngineTrade) {
    counted += 1;
    if (trade.entryAt !== null && trade.entryAt < lastClose) overlapped = true;
    lastClose = Math.max(lastClose, trade.at);
    checkConduct(trade);

    const before = nets.get(trade.day) ?? 0;
    const limit = dailyLimit();
    const seesOpen = maxLoss.open || !!dailyLoss?.open;
    if (seesOpen && (trade.worst === null || (maxLoss.open && maxLoss.floor === "every_high" && trade.best === null))) unseen.push(trade.id);
    /** Whether the open loss at the worst price already broke the rule, so the result doesn't break it twice. */
    let floorBroken = false;
    let dayBroken = false;
    if (trade.worst !== null) {
      const worst = Math.min(trade.worst, 0);
      if (maxLoss.open && balance + worst <= floor()) {
        floorBroken = true;
        broke("drawdown", maxLoss.onBreak, trade.day, trade.id, floor() - balance - worst, true);
      }
      if (dailyLoss?.open && limit !== null && before + worst <= -limit) {
        dayBroken = true;
        broke("daily_loss", dailyLoss.onBreak, trade.day, trade.id, -limit - before - worst, true);
      }
    }
    // The best price raises a floor that follows open profit before the exit is looked at.
    if (maxLoss.open && maxLoss.floor === "every_high" && trade.best !== null) high = Math.max(high, balance + Math.max(trade.best, 0));

    balance += trade.net;
    const net = before + trade.net;
    nets.set(trade.day, net);
    cycle.set(trade.day, (cycle.get(trade.day) ?? 0) + trade.net);
    lastTradeDay = trade.day;
    if (!floorBroken && balance <= floor()) broke("drawdown", maxLoss.onBreak, trade.day, trade.id, floor() - balance);
    if (dailyLoss && !dayBroken && limit !== null && net <= -limit) broke("daily_loss", dailyLoss.onBreak, trade.day, trade.id, -limit - net);
    if (maxLoss.floor === "every_high") high = Math.max(high, balance);

    const last = days.at(-1);
    const shown = { day: trade.day, net, balance, floor: floor() };
    if (last?.day === trade.day) days[days.length - 1] = shown;
    else days.push(shown);
    if (!keepCounting && !ended && rules.target !== null && profit() >= rules.target && blockersNow().length === 0) passed = { day: trade.day, at: trade.at, tradeId: trade.id };
  }

  function pay(payout: EnginePayout) {
    balance -= payout.amount;
    paidOut += payout.amount;
    cycle = new Map();
    cycleStart = balance;
    if (maxLoss.afterPayout !== null) locked = maxLoss.afterPayout;
    taken += 1;
    const last = days.at(-1);
    if (last) days[days.length - 1] = { ...last, balance, floor: floor() };
  }

  const events = [...trades.map((trade) => ({ at: trade.at, trade, payout: null })), ...payouts.map((payout) => ({ at: payout.at, trade: null, payout }))];
  // A stable sort: trades that closed at the same moment keep their order, and a payout comes after them.
  if (payouts.length > 0) events.sort((a, b) => a.at - b.at);
  for (const { trade, payout } of events) {
    moveTo((trade ?? payout).day);
    if (payout) {
      if (!ended) pay(payout);
    } else if (passed) notCounted.push({ id: trade.id, why: "passed" });
    else if (ended) notCounted.push({ id: trade.id, why: "ended" });
    else if (pausedOn) notCounted.push({ id: trade.id, why: "paused" });
    else take(trade);
  }
  if (!over()) moveTo(today);

  const todayNet = nets.get(today) ?? 0;
  const limit = dailyLimit();
  const pause = !ended && !passed ? (pausedOn as Break | null) : null;
  const { bestDay, winningDays, payout } = rules;
  const lowest = floor();
  const made = rules.target !== null && profit() >= rules.target;
  const cycleProfit = balance - cycleStart;
  return {
    state: ended ? "failed" : passed ? "passed" : pause ? "paused" : "running",
    start,
    balance,
    profit: profit(),
    today: todayNet,
    target: rules.target === null ? null : { goal: rules.target, left: Math.max(0, rules.target - profit()), part: Math.min(1, Math.max(0, profit() / rules.target)) },
    daily: limit === null ? null : { limit, left: pause?.rule === "daily_loss" ? 0 : Math.max(0, limit + todayNet) },
    drawdown: { floor: lowest, left: Math.max(0, balance - lowest) },
    daysTraded: nets.size,
    winningDays: winningDays && { done: winners(nets, winningDays.profit), count: winningDays.count, profit: winningDays.profit },
    consistency: bestDay && consistencyOf(bestDay.percent, nets, profit()),
    days,
    breaks,
    ended,
    passed,
    pause,
    blockers: made && !passed ? blockersNow() : [],
    counted,
    notCounted,
    unseen,
    overlapped,
    sizeNow: sizeAllowed(),
    payouts: taken,
    cycle: { profit: cycleProfit, days: cycle.size, winningDays: payout?.winningDays ? winners(cycle, payout.winningDays.profit) : 0, consistency: bestDay && consistencyOf(bestDay.percent, cycle, cycleProfit) },
  };
}

type Window = { from: number; to: number };

/** From the time to be flat by until the firm's next day begins. */
function flatWindow(day: string, flatBy: { time: string; timeZone: string }, { startsAt, timeZone }: { startsAt: string; timeZone: string }): Window {
  const { from: opens, to } = dayWindow(day, startsAt, timeZone);
  // The firm's day can touch two dates: the time that falls inside it is the one meant.
  const dates = [addDays(day, -1), day, addDays(day, 1)];
  const from = dates.map((date) => zonedInstant(date, flatBy.time, flatBy.timeZone).getTime()).find((at) => at > opens && at <= to);
  return { from: from ?? to, to };
}

/** When a firm's day begins and ends. One that starts in the afternoon is named after the next morning. */
export function dayWindow(day: string, startsAt: string, timeZone: string): Window {
  const first = startsAt >= "12:00" ? addDays(day, -1) : day;
  return { from: zonedInstant(first, startsAt, timeZone).getTime(), to: zonedInstant(addDays(first, 1), startsAt, timeZone).getTime() };
}

/** Whether a trade was open inside one of its days' windows. Closing at the very start of one is in time. */
function openWithin(first: string, last: string, windowOf: (day: string) => Window, entryAt: number, exitAt: number): boolean {
  for (let day = first; day <= last; day = addDays(day, 1)) {
    const { from, to } = windowOf(day);
    if (entryAt < to && exitAt > from) return true;
  }
  return false;
}

/** The firm's Saturday lies between the day it opened and the day it closed. */
function holdsWeekend(first: string, last: string): boolean {
  const toSaturday = (5 - weekdayIndex(first) + 7) % 7;
  return first !== last && addDays(first, toSaturday) < last;
}

// Before a trade ----------------------------------------------------------------------------------------------------

export type StopEffect = { does: "ends" | "pauses" | "leaves"; /** What could still be lost that day afterwards. */ left: number };

/** What losing this much would do to the account now. */
export function afterFullStop(status: Pick<StageStatus, "daily" | "drawdown">, rules: Pick<StageRules, "maxLoss" | "dailyLoss">, risk: number): StopEffect {
  const { daily, drawdown } = status;
  const [floorLeft, dayLeft] = [drawdown.left - risk, daily === null ? Infinity : daily.left - risk];
  if ((floorLeft <= 0 && rules.maxLoss.onBreak === "end") || (dayLeft <= 0 && rules.dailyLoss?.onBreak === "end")) return { does: "ends", left: 0 };
  if ((floorLeft <= 0 && rules.maxLoss.onBreak === "pause") || (dayLeft <= 0 && rules.dailyLoss?.onBreak === "pause")) return { does: "pauses", left: 0 };
  return { does: "leaves", left: Math.max(0, Math.min(floorLeft, dayLeft)) };
}

/** How many full losses in a row fit before the limit: the one that reaches it doesn't. */
export const lossesLeft = (room: number, risk: number): number => (risk > 0 ? Math.max(0, Math.ceil(room / risk) - 1) : 0);

// Payouts -------------------------------------------------------------------------------------------------------------

export type PayoutBlocker = Blocker | { what: "least"; most: number; least: number } | { what: "profit" };
export type PayoutQuote = {
  /** The most that can be taken out now. 0 while something is in the way. */
  most: number;
  least: number;
  split: number;
  blockers: PayoutBlocker[];
  /** Where the floor is afterwards. */
  floorAfter: number;
};

export function payoutQuote(rules: StageRules, status: StageStatus): PayoutQuote | null {
  const { payout, bestDay, maxLoss, start } = rules;
  if (!payout) return null;
  const { balance, cycle, payouts } = status;
  const blockers: PayoutBlocker[] = [];
  if (payout.days !== null && cycle.days < payout.days) blockers.push({ what: "days", left: payout.days - cycle.days });
  if (payout.winningDays && cycle.winningDays < payout.winningDays.count) blockers.push({ what: "winning_days", left: payout.winningDays.count - cycle.winningDays, profit: payout.winningDays.profit });
  if (bestDay?.payout && cycle.consistency?.best && !cycle.consistency.kept) {
    // Without a profit there's no share to show, and the missing profit says enough.
    if (cycle.consistency.share !== null) blockers.push({ what: "best_day", share: cycle.consistency.share, limit: bestDay.percent, profitNeeded: cycle.consistency.profitNeeded! });
  }
  const floorAfter = maxLoss.afterPayout ?? status.drawdown.floor;
  const inAccount = balance - start;
  const cap = payout.most.length > 0 ? payout.most[Math.min(payouts, payout.most.length - 1)] : Infinity;
  // The balance must stay above the floor it leaves behind.
  const possible = Math.max(0, Math.min(Math.floor((inAccount * payout.share) / 100), cap, inAccount - payout.buffer, balance - floorAfter - 1));
  if (possible <= 0) blockers.push({ what: "profit" });
  else if (possible < payout.least) blockers.push({ what: "least", most: possible, least: payout.least });
  const open = blockers.length === 0 && status.state !== "failed";
  return { most: open ? possible : 0, least: payout.least, split: payout.split, blockers, floorAfter };
}

// Fees ----------------------------------------------------------------------------------------------------------------

export type FeeKind = "evaluation" | "reset" | "monthly" | "activation" | "refund";
export type FeeLine = { kind: FeeKind; date: string; /** Negative: money back. */ amount: number };

/** The same day a number of months later, or the month's last day. */
export function monthsLater(date: string, months: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const last = new Date(Date.UTC(year, month - 1 + months + 1, 0));
  return new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), Math.min(day, last.getUTCDate()))).toISOString().slice(0, 10);
}

/** What an attempt has cost, from its rules and dates alone. */
export function attemptFees(
  fees: { evaluation: number | null; reset: number | null; monthly: number | null; activation: number | null; refunded: boolean },
  attempt: { first: boolean; startedOn: string; /** The last day of its evaluations: a pass, a failure, or today. */ evaluatedTo: string | null; fundedOn: string | null; firstPayoutOn: string | null },
): FeeLine[] {
  const lines: FeeLine[] = [];
  const minor = (amount: number) => Math.round(amount * 100);
  const reset = !attempt.first && fees.reset !== null;
  const entry = reset ? fees.reset : fees.evaluation;
  if (attempt.evaluatedTo !== null) {
    if (entry !== null) lines.push({ kind: reset ? "reset" : "evaluation", date: attempt.startedOn, amount: minor(entry) });
    if (fees.monthly !== null) {
      // A reset carries on in the month that was paid for.
      for (let month = reset ? 1 : 0; monthsLater(attempt.startedOn, month) <= attempt.evaluatedTo; month++) lines.push({ kind: "monthly", date: monthsLater(attempt.startedOn, month), amount: minor(fees.monthly) });
    }
  }
  if (attempt.fundedOn !== null && fees.activation !== null) lines.push({ kind: "activation", date: attempt.fundedOn, amount: minor(fees.activation) });
  if (attempt.firstPayoutOn !== null && fees.refunded && entry !== null && attempt.evaluatedTo !== null) lines.push({ kind: "refund", date: attempt.firstPayoutOn, amount: -minor(entry) });
  return lines;
}
