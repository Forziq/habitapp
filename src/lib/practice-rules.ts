// A firm's rules as data: one schema for the form, for Claude and for what is stored. No firm's name or habit is
// ever in code, so whatever changes a result and wasn't given is asked for (openQuestions), never assumed.
import { z } from "zod";
import { isTimeZone } from "./day";
import { shortMoney } from "./prop-firm";

export const RULES_VERSION = 1;

export const BREAKS = ["end", "pause", "warn"] as const;
export type BreakDoes = (typeof BREAKS)[number];
export const BREAK_WORDS: Record<BreakDoes, string> = { end: "ends the attempt", pause: "pauses trading until the firm’s next day", warn: "is only a warning" };

export const FLOORS = ["fixed", "end_of_day", "every_high"] as const;
export const MEASURES = ["closed", "open"] as const;

/** Money in the account's currency, as a number: 2500 or 99.5. */
const cash = z.number().positive("Use an amount above 0.").max(1_000_000_000).refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, "Use at most two decimals.");
const share = z.number().positive("Use a percentage above 0.").max(100, "Use a percentage up to 100.");
const whole = (most: number) => z.number().int("Use a whole number.").min(1).max(most);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM.");
const timeZone = z.string().refine(isTimeZone, "Unknown time zone. Use an IANA name like America/New_York.").describe("An IANA time zone, e.g. America/New_York, so clock changes work by themselves.");
const label = z.string().trim().min(1).max(60);

const limit = z.union([z.strictObject({ money: cash }), z.strictObject({ percent: share })]).describe("{ money: 2500 } or { percent: 10 }, of the stage's starting balance.");
export type Limit = z.output<typeof limit>;

const onBreak = z.enum(BREAKS).nullable().default(null).describe("What breaking it does: end (the attempt), pause (until the firm's next day) or warn. Null: the page doesn't say, so ask Egor.");
const measures = z.enum(MEASURES).nullable().default(null).describe("closed: only the closed balance counts. open: open profit and loss counts too. Null: not said, so ask.");

const stage = z.strictObject({
  kind: z.enum(["evaluation", "funded"]),
  startBalance: cash.nullable().default(null).describe("Only when this stage starts from another balance than the account size."),
  target: limit.nullable().default(null).describe("The profit target. Null for a funded stage."),
  maxLoss: z.strictObject({
    limit,
    floor: z.enum(FLOORS).nullable().default(null).describe("fixed: the lowest balance never moves. end_of_day: it follows the best end of day. every_high: it follows every new high. Null: ask."),
    measures,
    stopsAtProfit: z.number().min(-1_000_000_000).max(1_000_000_000).nullable().default(null).describe("The floor stops rising at the starting balance plus this: 0 is the start, 100 is the start + $100. Null: it never stops."),
    afterPayoutProfit: z.number().min(-1_000_000_000).max(1_000_000_000).nullable().default(null).describe("After the first payout the floor goes to the starting balance plus this and stays there. Null: a payout doesn't move it."),
    onBreak,
  }).describe("The maximum loss, also called drawdown."),
  dailyLoss: z.strictObject({
    limit,
    of: z.enum(["size", "day_open"]).default("size").describe("What a percentage is of: the starting balance, or the balance the day opened with."),
    measures,
    onBreak,
  }).nullable().default(null),
  bestDay: z.strictObject({
    percent: share,
    blocks: z.array(z.enum(["pass", "payout"])).max(2).default([]).describe("What a best day that is too big holds back. Empty: not said, so ask."),
  }).nullable().default(null).describe("Consistency: the best day may be at most this share of the profit."),
  days: z.strictObject({
    trading: whole(365).nullable().default(null).describe("Fewest days with a trade."),
    winning: z.strictObject({ count: whole(365), profit: cash.nullable().default(null).describe("What a day must make to count. Null: any profit.") }).nullable().default(null),
    limit: z.strictObject({ days: whole(3650), onBreak }).nullable().default(null).describe("Calendar days the stage may take."),
    gap: z.strictObject({ days: whole(365), onBreak }).nullable().default(null).describe("The longest run of calendar days without a trade."),
  }).nullable().default(null),
  size: z.strictObject({
    most: z.number().positive().max(100_000).describe("Contracts or lots in one trade."),
    steps: z.array(z.strictObject({ profit: z.number().min(0).max(1_000_000_000), most: z.number().positive().max(100_000) })).max(20).default([]).describe("Scaling plan: from this profit on, this many. most is what counts below the first step."),
    follows: z.enum(["now", "end_of_day"]).nullable().default(null).describe("Which profit the steps go by: the closed profit at that moment, or at the last end of day. Null: ask when there are steps."),
    onBreak,
  }).nullable().default(null),
  risk: z.strictObject({
    stop: z.boolean().default(false).describe("Every trade needs a stop."),
    most: limit.nullable().default(null).describe("The most one trade may lose at its stop."),
    onBreak,
  }).nullable().default(null),
  time: z.strictObject({
    flatBy: z.strictObject({ time, timeZone }).nullable().default(null).describe("Nothing may be open from this time until the firm's next day starts."),
    overnight: z.boolean().default(true).describe("false: no trade may be held into the firm's next day."),
    weekend: z.boolean().default(true).describe("false: no trade may be held over the weekend."),
    shortest: whole(86_400).nullable().default(null).describe("Fewest seconds a trade must be held."),
    onBreak,
  }).nullable().default(null),
  news: z.strictObject({
    before: z.number().int().min(0).max(60).describe("Minutes before a high impact event."),
    after: z.number().int().min(0).max(60),
    covers: z.enum(["open_close", "holding"]).nullable().default(null).describe("open_close: no opening or closing in the window. holding: nothing may be open in it. Null: ask."),
    onBreak,
  }).nullable().default(null),
  payout: z.strictObject({
    days: whole(365).nullable().default(null).describe("Trading days needed since the start or the last payout."),
    winning: z.strictObject({ count: whole(365), profit: cash.nullable().default(null) }).nullable().default(null).describe("Winning days needed since the start or the last payout."),
    least: cash.nullable().default(null),
    most: z.array(cash).max(24).default([]).describe("The highest amount for the first payout, the second and so on. The last one holds for the rest. Empty: no cap."),
    share: share.nullable().default(null).describe("How much of the profit may be taken out. Null: all of it."),
    split: share.nullable().default(null).describe("The percentage of a payout Egor keeps. Null: ask."),
    buffer: z.number().min(0).max(1_000_000_000).default(0).describe("Profit that must stay in the account."),
  }).nullable().default(null).describe("Funded stages only."),
});
export type StageInput = z.output<typeof stage>;

const fee = cash.nullable().default(null);
export const practiceRules = z.strictObject({
  name: label.describe("The account's name, e.g. \"Example 50K\"."),
  firm: label,
  source: z.strictObject({ link: z.url({ protocol: /^https?$/ }).max(500).nullable().default(null).describe("The rule page. Null: typed in, pasted or from a file."), date: z.iso.date().describe("The day the rules were read.") }),
  market: z.enum(["futures", "forex"]),
  currency: z.enum(["EUR", "USD", "GBP", "CHF", "JPY", "AUD", "CAD", "NZD"]),
  size: cash.describe("The account size the firm names."),
  day: z.strictObject({ startsAt: time.nullable().default(null), timeZone: timeZone.nullable().default(null) }).describe("When the firm's day begins, which is when a daily limit starts again. Null: ask."),
  fees: z.strictObject({
    evaluation: fee.describe("Paid once at the start."),
    reset: fee.describe("For another attempt after a failed one. Null: the evaluation price again."),
    monthly: fee.describe("Paid at the start of an evaluation and every month it goes on."),
    activation: fee.describe("Paid when the funded stage starts."),
    refunded: z.boolean().default(false).describe("The evaluation price comes back with the first payout."),
  }),
  stages: z.array(stage).min(1, "Add at least one stage.").max(6).describe("In order: the evaluation stages, then the funded one."),
  reminders: z.array(z.string().trim().min(1).max(300)).max(20).default([]).describe("Rules none of the fields can hold, in short plain words. The app shows them and doesn't check them."),
});
export type PracticeRules = z.output<typeof practiceRules>;
export type PracticeRulesInput = z.input<typeof practiceRules>;

export const stageName = (rules: PracticeRules, index: number): string => {
  if (rules.stages[index]?.kind === "funded") return "Funded";
  return rules.stages.filter((one) => one.kind === "evaluation").length > 1 ? `Evaluation ${index + 1}` : "Evaluation";
};

// In minor units --------------------------------------------------------------------------------------------

const minor = (amount: number) => Math.round(amount * 100);
const limitMinor = (value: Limit, of: number) => ("money" in value ? minor(value.money) : Math.round((of * value.percent) / 100));

/** One stage's rules with every amount in minor units and every balance worked out, for the engine. */
export type StageRules = {
  kind: "evaluation" | "funded";
  start: number;
  target: number | null;
  maxLoss: { limit: number; floor: (typeof FLOORS)[number]; open: boolean; stopsAt: number | null; afterPayout: number | null; onBreak: BreakDoes };
  dailyLoss: { limit: number; /** In place of limit: a percentage of the day's opening balance. */ percentOfOpen: number | null; open: boolean; onBreak: BreakDoes } | null;
  bestDay: { percent: number; pass: boolean; payout: boolean } | null;
  tradingDays: number | null;
  winningDays: { count: number; profit: number } | null;
  timeLimit: { days: number; onBreak: BreakDoes } | null;
  gap: { days: number; onBreak: BreakDoes } | null;
  size: { most: number; steps: { profit: number; most: number }[]; endOfDay: boolean; onBreak: BreakDoes } | null;
  stop: { onBreak: BreakDoes } | null;
  risk: { most: number; onBreak: BreakDoes } | null;
  flatBy: { time: string; timeZone: string; onBreak: BreakDoes } | null;
  overnight: { onBreak: BreakDoes } | null;
  weekend: { onBreak: BreakDoes } | null;
  shortest: { seconds: number; onBreak: BreakDoes } | null;
  news: { before: number; after: number; holding: boolean; onBreak: BreakDoes } | null;
  payout: { days: number | null; winningDays: { count: number; profit: number } | null; least: number; most: number[]; share: number; split: number; buffer: number } | null;
};

/** What is still unanswered can't get here: setting up asks for it first. */
const does = (value: BreakDoes | null): BreakDoes => value ?? "end";

export function stageRules(rules: PracticeRules, index: number): StageRules {
  const one = rules.stages[index];
  const start = minor(one.startBalance ?? rules.size);
  const { maxLoss, dailyLoss, bestDay, days, size, risk, time: hours, news, payout } = one;
  const winning = (value: { count: number; profit: number | null } | null | undefined) => (value ? { count: value.count, profit: value.profit === null ? 1 : minor(value.profit) } : null);
  return {
    kind: one.kind,
    start,
    target: one.target && limitMinor(one.target, start),
    maxLoss: {
      limit: limitMinor(maxLoss.limit, start),
      floor: maxLoss.floor ?? "fixed",
      open: maxLoss.measures === "open",
      stopsAt: maxLoss.floor === "fixed" || maxLoss.stopsAtProfit === null ? null : start + minor(maxLoss.stopsAtProfit),
      afterPayout: maxLoss.afterPayoutProfit === null ? null : start + minor(maxLoss.afterPayoutProfit),
      onBreak: does(maxLoss.onBreak),
    },
    dailyLoss: dailyLoss && {
      limit: limitMinor(dailyLoss.limit, start),
      percentOfOpen: dailyLoss.of === "day_open" && "percent" in dailyLoss.limit ? dailyLoss.limit.percent : null,
      open: dailyLoss.measures === "open",
      onBreak: does(dailyLoss.onBreak),
    },
    bestDay: bestDay && { percent: bestDay.percent, pass: bestDay.blocks.includes("pass"), payout: bestDay.blocks.includes("payout") },
    tradingDays: days?.trading ?? null,
    winningDays: winning(days?.winning),
    timeLimit: days?.limit ? { days: days.limit.days, onBreak: does(days.limit.onBreak) } : null,
    gap: days?.gap ? { days: days.gap.days, onBreak: does(days.gap.onBreak) } : null,
    size: size && { most: size.most, steps: size.steps.map((step) => ({ profit: minor(step.profit), most: step.most })).sort((a, b) => a.profit - b.profit), endOfDay: size.follows === "end_of_day", onBreak: does(size.onBreak) },
    stop: risk?.stop ? { onBreak: does(risk.onBreak) } : null,
    risk: risk?.most ? { most: limitMinor(risk.most, start), onBreak: does(risk.onBreak) } : null,
    flatBy: hours?.flatBy ? { ...hours.flatBy, onBreak: does(hours.onBreak) } : null,
    overnight: hours && !hours.overnight ? { onBreak: does(hours.onBreak) } : null,
    weekend: hours && !hours.weekend ? { onBreak: does(hours.onBreak) } : null,
    shortest: hours?.shortest ? { seconds: hours.shortest, onBreak: does(hours.onBreak) } : null,
    news: news && { before: news.before, after: news.after, holding: news.covers === "holding", onBreak: does(news.onBreak) },
    payout: payout && {
      days: payout.days,
      winningDays: winning(payout.winning),
      least: payout.least === null ? 0 : minor(payout.least),
      most: payout.most.map(minor),
      share: payout.share ?? 100,
      split: payout.split ?? 100,
      buffer: minor(payout.buffer),
    },
  };
}

// Reading a set of rules back ---------------------------------------------------------------------------------

/** What changes the result and wasn't given, as questions. Nothing is saved until there are none. */
export function openQuestions(rules: PracticeRules): string[] {
  const asked: string[] = [];
  const { startsAt, timeZone: zone } = rules.day;
  if (startsAt === null) asked.push("When does the firm’s day start?");
  if (zone === null) asked.push("In which time zone is that?");
  rules.stages.forEach((one, i) => {
    const name = stageName(rules, i);
    const ask = (missing: boolean, question: string) => missing && asked.push(`${name}: ${question}`);
    const breaks = (rule: { onBreak: BreakDoes | null } | null | undefined, what: string) => ask(!!rule && rule.onBreak === null, `what happens when ${what}: does the attempt end, does trading stop until the next day, or is it a warning?`);
    ask(one.maxLoss.floor === null, "does the maximum loss stay fixed, follow the best end of day, or follow every new high?");
    ask(one.maxLoss.measures === null, "does open profit and loss count towards the maximum loss, or only the closed balance?");
    breaks(one.maxLoss, "the maximum loss is reached");
    ask(!!one.dailyLoss && one.dailyLoss.measures === null, "does open profit and loss count towards the daily loss, or only closed trades?");
    breaks(one.dailyLoss, "the daily loss is reached");
    ask(!!one.bestDay && one.bestDay.blocks.length === 0, "does a best day that’s too big hold back passing, a payout, or both?");
    breaks(one.days?.limit, "the time runs out");
    breaks(one.days?.gap, "there’s no trade for too long");
    breaks(one.size, "a trade is too big");
    ask(!!one.size && one.size.steps.length > 0 && one.size.follows === null, "does the size plan follow the profit at that moment, or at the last end of day?");
    breaks(one.risk, "a trade has no stop or risks too much");
    breaks(one.time, "a trade is open when it shouldn’t be");
    ask(!!one.news && one.news.covers === null, "around news, is it opening and closing that isn’t allowed, or holding a trade at all?");
    breaks(one.news, "a trade is too close to news");
    ask(!!one.payout && one.payout.split === null, "what share of a payout is yours?");
    ask(one.kind === "evaluation" && one.target === null, "what is the profit target?");
  });
  return asked;
}

/** What can't be true together. Nothing is saved until there is none. */
export function contradictions(rules: PracticeRules): string[] {
  const wrong: string[] = [];
  const firstFunded = rules.stages.findIndex((one) => one.kind === "funded");
  if (firstFunded !== -1 && firstFunded !== rules.stages.length - 1) wrong.push("The funded stage has to be the last one, and there can only be one.");
  rules.stages.forEach((one, i) => {
    const say = (is: boolean, words: string) => is && wrong.push(`${stageName(rules, i)}: ${words}`);
    const { start, maxLoss, dailyLoss, risk, target, bestDay, payout, tradingDays, winningDays, timeLimit, size } = stageRules(rules, i);
    say(maxLoss.limit >= start, "the maximum loss is as big as the account.");
    say(maxLoss.stopsAt !== null && maxLoss.stopsAt < start - maxLoss.limit, "the floor starts above the balance where it should stop.");
    say(maxLoss.floor === "fixed" && one.maxLoss.stopsAtProfit !== null, "a fixed floor doesn’t move, so it can’t stop anywhere.");
    say(maxLoss.afterPayout !== null && payout === null, "the floor moves after a payout, but there are no payouts.");
    say(!!dailyLoss && dailyLoss.percentOfOpen === null && dailyLoss.limit > maxLoss.limit, "the daily loss is bigger than the maximum loss, so it can never be reached.");
    say(one.dailyLoss?.of === "day_open" && "money" in one.dailyLoss.limit, "the daily loss is an amount, so it can’t be a share of the day’s opening balance.");
    say(!!risk && risk.most > maxLoss.limit, "one trade may risk more than the maximum loss.");
    say(one.kind === "funded" && target !== null, "a funded stage has no profit target.");
    say(one.kind === "evaluation" && payout !== null, "an evaluation has no payouts.");
    say(!!bestDay?.payout && payout === null, "the best day holds back payouts, but there are none.");
    say(!!bestDay?.pass && target === null, "the best day holds back passing, but there’s no target to pass.");
    const needed = Math.max(tradingDays ?? 0, winningDays?.count ?? 0);
    say(!!timeLimit && needed > timeLimit.days, "it needs more trading days than the time limit has.");
    say(!!size && size.steps.some((step, at) => step.profit === size.steps[at - 1]?.profit), "two steps of the size plan start at the same profit.");
    say(!!payout && payout.most.some((amount) => amount < payout.least), "a payout’s highest amount is under the smallest one allowed.");
    say(!!one.time?.shortest && !!one.time.flatBy && one.time.shortest >= 86_400, "a trade would have to be held for a whole day and be closed the same day.");
  });
  return wrong;
}

const money = (amount: number, currency: string) => shortMoney(minor(amount), currency);
const times = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** Every rule in plain words, for Egor to check against the firm's page. */
export function rulesInWords(rules: PracticeRules): { title: string; lines: string[] }[] {
  const { currency, fees, day } = rules;
  const cashWords = (amount: number) => money(amount, currency);
  const limitWords = (value: Limit, of: number) => ("money" in value ? cashWords(value.money) : `${value.percent}% (${cashWords((of * value.percent) / 100)})`);
  const broken = (value: BreakDoes | null) => (value === null ? "not said what breaking it does" : `breaking it ${BREAK_WORDS[value]}`);
  const measured = (value: (typeof MEASURES)[number] | null) => (value === null ? "not said if open profit and loss counts" : value === "open" ? "open profit and loss counts" : "only closed trades count");
  const winning = ({ count, profit }: { count: number; profit: number | null }) => `${times(count, "winning day")}${profit === null ? "" : ` of at least ${cashWords(profit)}`}`;
  const paid = [
    fees.evaluation !== null && `Evaluation: ${cashWords(fees.evaluation)}${fees.refunded ? ", back with the first payout" : ""}.`,
    fees.reset !== null && `Another attempt: ${cashWords(fees.reset)}.`,
    fees.monthly !== null && `Every month of an evaluation: ${cashWords(fees.monthly)}.`,
    fees.activation !== null && `Activation when funded: ${cashWords(fees.activation)}.`,
  ].filter((line) => line !== false);
  return [
    {
      title: rules.name,
      lines: [
        `${rules.firm}, ${rules.market}, ${cashWords(rules.size)} in ${currency}.`,
        `The firm’s day starts at ${day.startsAt ?? "a time that wasn’t given"}${day.timeZone ? `, ${day.timeZone} time` : ""}.`,
        ...(paid.length > 0 ? paid : ["No prices given, so attempts cost nothing here."]),
      ],
    },
    ...rules.stages.map((one, i) => {
      const start = one.startBalance ?? rules.size;
      const { maxLoss, dailyLoss, bestDay, days, size, risk, time: hours, news, payout } = one;
      const over = (profit: number) => (profit === 0 ? "the starting balance" : `the start ${profit > 0 ? "+" : "−"} ${cashWords(Math.abs(profit))}`);
      const floor = { fixed: "the floor never moves", end_of_day: "the floor follows the best end of day", every_high: "the floor follows every new high" };
      return {
        title: stageName(rules, i),
        lines: [
          one.startBalance !== null && `Starts with ${cashWords(one.startBalance)}.`,
          one.target && `Profit target: ${limitWords(one.target, start)}.`,
          `Maximum loss: ${limitWords(maxLoss.limit, start)}, ${maxLoss.floor ? floor[maxLoss.floor] : "not said if the floor moves"}${maxLoss.stopsAtProfit !== null ? ` and stops at ${over(maxLoss.stopsAtProfit)}` : maxLoss.floor && maxLoss.floor !== "fixed" ? " and never stops" : ""}. ${capital(measured(maxLoss.measures))}; ${broken(maxLoss.onBreak)}.`,
          maxLoss.afterPayoutProfit !== null && `After the first payout the floor goes to ${over(maxLoss.afterPayoutProfit)} and stays there.`,
          dailyLoss && `Daily loss: ${dailyLoss.of === "day_open" && "percent" in dailyLoss.limit ? `${dailyLoss.limit.percent}% of the day’s opening balance` : limitWords(dailyLoss.limit, start)}. ${capital(measured(dailyLoss.measures))}; ${broken(dailyLoss.onBreak)}.`,
          bestDay && `Best day: at most ${bestDay.percent}% of the profit${bestDay.blocks.length > 0 ? `, or it holds back ${bestDay.blocks.map((what) => (what === "pass" ? "passing" : "payouts")).join(" and ")}` : ", not said what it holds back"}.`,
          days?.trading && `At least ${times(days.trading, "trading day")}.`,
          days?.winning && `At least ${winning(days.winning)}.`,
          days?.limit && `At most ${times(days.limit.days, "calendar day")}; ${broken(days.limit.onBreak)}.`,
          days?.gap && `No more than ${times(days.gap.days, "day")} without a trade; ${broken(days.gap.onBreak)}.`,
          size && `Size: at most ${size.most}${size.steps.map((step) => `, ${step.most} from ${cashWords(step.profit)} profit`).join("")}${size.follows === "end_of_day" ? ", by the last end of day" : ""}; ${broken(size.onBreak)}.`,
          risk && `${[risk.stop && "Every trade needs a stop", risk.most && `${risk.stop ? "and may lose" : "A trade may lose"} at most ${limitWords(risk.most, start)}`].filter(Boolean).join(" ") || "Risk rule without a limit"}; ${broken(risk.onBreak)}.`,
          hours?.flatBy && `Flat by ${hours.flatBy.time}, ${hours.flatBy.timeZone} time; ${broken(hours.onBreak)}.`,
          hours && !hours.overnight && `No holding overnight; ${broken(hours.onBreak)}.`,
          hours && !hours.weekend && `No holding over the weekend; ${broken(hours.onBreak)}.`,
          hours?.shortest && `A trade is held for at least ${times(hours.shortest, "second")}; ${broken(hours.onBreak)}.`,
          news && `News: from ${news.before} min before to ${news.after} min after a high impact event ${news.covers === "holding" ? "nothing may be open" : news.covers === "open_close" ? "no opening or closing" : "something isn’t allowed, not said what"}; ${broken(news.onBreak)}.`,
          payout && `Payout: ${[payout.days && times(payout.days, "trading day"), payout.winning && winning(payout.winning)].filter(Boolean).join(" and ") || "any time"}${payout.share !== null && payout.share < 100 ? `, up to ${payout.share}% of the profit` : ""}${payout.least !== null ? `, at least ${cashWords(payout.least)}` : ""}${payout.most.length > 0 ? `, at most ${payout.most.map(cashWords).join(", then ")}` : ""}${payout.buffer > 0 ? `, ${cashWords(payout.buffer)} of profit stays in` : ""}. ${payout.split === null ? "Not said what share is yours" : `You keep ${payout.split}%`}.`,
        ].filter((line): line is string => typeof line === "string"),
      };
    }),
  ];
}

const capital = (text: string) => text.replace(/^./, (letter) => letter.toUpperCase());

/** What the app can't check, or only with his help. Shown, never counted. */
export function cannotCheck(rules: PracticeRules): string[] {
  const any = (is: (one: StageInput) => boolean) => rules.stages.some(is);
  return [
    any(({ maxLoss, dailyLoss }) => maxLoss.measures === "open" || dailyLoss?.measures === "open") && "Open profit and loss: only from the worst and best price typed on a trade.",
    any(({ news }) => news !== null) && "News: only for weeks whose calendar was in the app.",
    "Trades open at the same time: each is checked on its own.",
    ...rules.reminders,
  ].filter((line) => line !== false);
}
