// Three invented firms, as Claude would hand their rules over. Used by the engine's tests and the services'.
import type { PracticeRulesInput } from "@/lib/practice-rules";

const source = { link: null, date: "2026-12-01" };
const noFees = { evaluation: null };

/** Futures: the floor follows the end of day and stops at the start + $100, no daily limit, best day 50% while evaluated. */
export const HARBOUR: PracticeRulesInput = {
  name: "Harbour 50K",
  firm: "Harbour Example",
  source,
  market: "futures",
  currency: "USD",
  size: 50_000,
  day: { startsAt: "18:00", timeZone: "America/New_York" },
  fees: { evaluation: 150, reset: 90, activation: 130 },
  stages: [
    { kind: "evaluation", target: { money: 3000 }, maxLoss: { limit: { money: 2000 }, floor: "end_of_day", measures: "closed", stopsAtProfit: 100, onBreak: "end" }, bestDay: { percent: 50, blocks: ["pass"] } },
    {
      kind: "funded",
      maxLoss: { limit: { money: 2000 }, floor: "end_of_day", measures: "closed", stopsAtProfit: 100, afterPayoutProfit: 100, onBreak: "end" },
      payout: { winning: { count: 5, profit: 150 }, share: 50, most: [2000, 2500], least: 250, split: 90 },
    },
  ],
};

/** Futures: open profit counts, the daily limit pauses, a size plan, and flat by a time in another zone. */
export const LANTERN: PracticeRulesInput = {
  name: "Lantern 50K",
  firm: "Lantern Example",
  source,
  market: "futures",
  currency: "USD",
  size: 50_000,
  day: { startsAt: "18:00", timeZone: "America/New_York" },
  fees: { ...noFees, monthly: 49 },
  stages: [
    {
      kind: "evaluation",
      target: { money: 3000 },
      maxLoss: { limit: { money: 2000 }, floor: "every_high", measures: "open", onBreak: "end" },
      dailyLoss: { limit: { money: 1000 }, measures: "open", onBreak: "pause" },
      size: { most: 2, steps: [{ profit: 1500, most: 3 }, { profit: 2000, most: 5 }], follows: "end_of_day", onBreak: "warn" },
      time: { flatBy: { time: "15:10", timeZone: "America/Chicago" }, onBreak: "end" },
    },
  ],
  reminders: ["No copying trades between accounts."],
};

/** Forex: two evaluations, a fixed 10% loss, a 5% daily limit that counts open losses and ends it, news when funded. */
export const MERIDIAN: PracticeRulesInput = {
  name: "Meridian 100K",
  firm: "Meridian Example",
  source: { link: "https://example.com/rules", date: "2026-12-01" },
  market: "forex",
  currency: "USD",
  size: 100_000,
  day: { startsAt: "00:00", timeZone: "Europe/Prague" },
  fees: { evaluation: 500, refunded: true },
  stages: [
    ...[10, 5].map((percent) => ({
      kind: "evaluation" as const,
      target: { percent },
      maxLoss: { limit: { percent: 10 }, floor: "fixed" as const, measures: "open" as const, onBreak: "end" as const },
      dailyLoss: { limit: { percent: 5 }, measures: "open" as const, onBreak: "end" as const },
      days: { trading: 4 },
    })),
    {
      kind: "funded",
      maxLoss: { limit: { percent: 10 }, floor: "fixed", measures: "open", onBreak: "end" },
      dailyLoss: { limit: { percent: 5 }, measures: "open", onBreak: "end" },
      news: { before: 2, after: 2, covers: "open_close", onBreak: "warn" },
      payout: { days: 4, split: 80 },
    },
  ],
};
