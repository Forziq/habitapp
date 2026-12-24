// A practice account's rules as the texts and choices of a form, and back.
import type { BreakDoes, PracticeRules, StageInput } from "./practice-rules";

type Unit = "money" | "percent";
type Winning = { count: string; profit: string };

export type StageForm = {
  kind: "evaluation" | "funded";
  startBalance: string;
  target: string;
  targetIn: Unit;
  loss: string;
  lossIn: Unit;
  floor: string;
  lossMeasures: string;
  stopsAt: string;
  afterPayout: string;
  lossBreak: string;
  daily: string;
  dailyIn: Unit | "day_open";
  dailyMeasures: string;
  dailyBreak: string;
  bestDay: string;
  /** "pass", "payout" or "pass payout". */
  bestDayBlocks: string;
  tradingDays: string;
  winning: Winning;
  timeLimit: string;
  timeLimitBreak: string;
  gap: string;
  gapBreak: string;
  size: string;
  steps: { profit: string; most: string }[];
  follows: string;
  sizeBreak: string;
  stop: boolean;
  risk: string;
  riskIn: Unit;
  riskBreak: string;
  flatBy: string;
  flatZone: string;
  overnight: boolean;
  weekend: boolean;
  shortest: string;
  timeBreak: string;
  newsBefore: string;
  newsAfter: string;
  newsCovers: string;
  newsBreak: string;
  payoutDays: string;
  payoutWinning: Winning;
  payoutLeast: string;
  /** "2000, 2500": the first, the second, and so on. */
  payoutMost: string;
  payoutShare: string;
  payoutSplit: string;
  payoutBuffer: string;
};

export type RulesForm = {
  name: string;
  firm: string;
  size: string;
  startsAt: string;
  timeZone: string;
  evaluation: string;
  reset: string;
  monthly: string;
  activation: string;
  refunded: boolean;
  /** One a line. */
  reminders: string;
  stages: StageForm[];
};

const text = (value: number | null | undefined) => (value == null ? "" : String(value));

function limitText(limit: { money: number } | { percent: number } | null | undefined): { value: string; unit: Unit } {
  if (!limit) return { value: "", unit: "money" };
  return "money" in limit ? { value: String(limit.money), unit: "money" } : { value: String(limit.percent), unit: "percent" };
}

export function stageToForm({ kind, startBalance, target, maxLoss, dailyLoss, bestDay, days, size, risk, time, news, payout }: StageInput): StageForm {
  const [aim, loss, daily, most] = [limitText(target), limitText(maxLoss.limit), limitText(dailyLoss?.limit), limitText(risk?.most)];
  const winning = (value: { count: number; profit: number | null } | null | undefined): Winning => ({ count: text(value?.count), profit: text(value?.profit) });
  return {
    kind,
    startBalance: text(startBalance),
    target: aim.value,
    targetIn: aim.unit,
    loss: loss.value,
    lossIn: loss.unit,
    floor: maxLoss.floor ?? "",
    lossMeasures: maxLoss.measures ?? "",
    stopsAt: text(maxLoss.stopsAtProfit),
    afterPayout: text(maxLoss.afterPayoutProfit),
    lossBreak: maxLoss.onBreak ?? "",
    daily: daily.value,
    dailyIn: dailyLoss?.of === "day_open" ? "day_open" : daily.unit,
    dailyMeasures: dailyLoss?.measures ?? "",
    dailyBreak: dailyLoss?.onBreak ?? "",
    bestDay: text(bestDay?.percent),
    bestDayBlocks: [...(bestDay?.blocks ?? [])].sort().join(" "),
    tradingDays: text(days?.trading),
    winning: winning(days?.winning),
    timeLimit: text(days?.limit?.days),
    timeLimitBreak: days?.limit?.onBreak ?? "",
    gap: text(days?.gap?.days),
    gapBreak: days?.gap?.onBreak ?? "",
    size: text(size?.most),
    steps: size?.steps.map((step) => ({ profit: String(step.profit), most: String(step.most) })) ?? [],
    follows: size?.follows ?? "",
    sizeBreak: size?.onBreak ?? "",
    stop: risk?.stop ?? false,
    risk: most.value,
    riskIn: most.unit,
    riskBreak: risk?.onBreak ?? "",
    flatBy: time?.flatBy?.time ?? "",
    flatZone: time?.flatBy?.timeZone ?? "",
    overnight: time?.overnight ?? true,
    weekend: time?.weekend ?? true,
    shortest: text(time?.shortest),
    timeBreak: time?.onBreak ?? "",
    newsBefore: text(news?.before),
    newsAfter: text(news?.after),
    newsCovers: news?.covers ?? "",
    newsBreak: news?.onBreak ?? "",
    payoutDays: text(payout?.days),
    payoutWinning: winning(payout?.winning),
    payoutLeast: text(payout?.least),
    payoutMost: payout?.most.join(", ") ?? "",
    payoutShare: text(payout?.share),
    payoutSplit: text(payout?.split),
    payoutBuffer: payout?.buffer ? String(payout.buffer) : "",
  };
}

export function rulesToForm({ name, firm, size, day, fees, reminders, stages }: PracticeRules): RulesForm {
  return {
    name,
    firm,
    size: String(size),
    startsAt: day.startsAt ?? "",
    timeZone: day.timeZone ?? "",
    evaluation: text(fees.evaluation),
    reset: text(fees.reset),
    monthly: text(fees.monthly),
    activation: text(fees.activation),
    refunded: fees.refunded,
    reminders: reminders.join("\n"),
    stages: stages.map(stageToForm),
  };
}

/** What was typed as a number. NaN for something else, which the schema then refuses by name. */
function number(value: string): number | null {
  const clean = value.replace(/[\s,$€£%]/g, "").replace("−", "-");
  return clean === "" ? null : Number(clean);
}

const choice = <T extends string>(value: string) => (value === "" ? null : (value as T));

function formToStage(form: StageForm, zone: string): StageInput {
  const limit = (value: string, unit: Unit) => {
    const amount = number(value);
    return amount === null ? null : unit === "money" ? { money: amount } : { percent: amount };
  };
  const winning = ({ count, profit }: Winning) => {
    const many = number(count);
    return many === null ? null : { count: many, profit: number(profit) };
  };
  const breaks = (value: string) => choice<BreakDoes>(value);
  const funded = form.kind === "funded";
  const [trading, won, timeLimit, gap] = [number(form.tradingDays), winning(form.winning), number(form.timeLimit), number(form.gap)];
  const daily = limit(form.daily, form.dailyIn === "money" ? "money" : "percent");
  const [size, risk, shortest, bestDay] = [number(form.size), limit(form.risk, form.riskIn), number(form.shortest), number(form.bestDay)];
  const [before, after] = [number(form.newsBefore), number(form.newsAfter)];
  return {
    kind: form.kind,
    startBalance: number(form.startBalance),
    target: funded ? null : limit(form.target, form.targetIn),
    maxLoss: {
      limit: limit(form.loss, form.lossIn) ?? { money: NaN },
      floor: choice(form.floor),
      measures: choice(form.lossMeasures),
      stopsAtProfit: form.floor === "fixed" ? null : number(form.stopsAt),
      afterPayoutProfit: funded ? number(form.afterPayout) : null,
      onBreak: breaks(form.lossBreak),
    },
    dailyLoss: daily && { limit: daily, of: form.dailyIn === "day_open" ? "day_open" : "size", measures: choice(form.dailyMeasures), onBreak: breaks(form.dailyBreak) },
    bestDay: bestDay === null ? null : { percent: bestDay, blocks: form.bestDayBlocks.split(" ").filter((one): one is "pass" | "payout" => one === "pass" || one === "payout") },
    days: trading === null && !won && timeLimit === null && gap === null ? null : {
      trading,
      winning: won,
      limit: timeLimit === null ? null : { days: timeLimit, onBreak: breaks(form.timeLimitBreak) },
      gap: gap === null ? null : { days: gap, onBreak: breaks(form.gapBreak) },
    },
    size: size === null ? null : {
      most: size,
      steps: form.steps.filter((step) => step.profit.trim() || step.most.trim()).map((step) => ({ profit: number(step.profit) ?? NaN, most: number(step.most) ?? NaN })),
      follows: choice(form.follows),
      onBreak: breaks(form.sizeBreak),
    },
    risk: !form.stop && !risk ? null : { stop: form.stop, most: risk, onBreak: breaks(form.riskBreak) },
    time: !form.flatBy && form.overnight && form.weekend && shortest === null ? null : {
      flatBy: form.flatBy ? { time: form.flatBy, timeZone: form.flatZone || zone } : null,
      overnight: form.overnight,
      weekend: form.weekend,
      shortest,
      onBreak: breaks(form.timeBreak),
    },
    news: before === null && after === null ? null : { before: before ?? 0, after: after ?? 0, covers: choice(form.newsCovers), onBreak: breaks(form.newsBreak) },
    payout: !funded ? null : {
      days: number(form.payoutDays),
      winning: winning(form.payoutWinning),
      least: number(form.payoutLeast),
      most: form.payoutMost.split(/[;,\s]+/).filter(Boolean).map((one) => number(one) ?? NaN),
      share: number(form.payoutShare),
      split: number(form.payoutSplit),
      buffer: number(form.payoutBuffer) ?? 0,
    },
  };
}

/** before: what the form doesn't show, like where the rules came from. */
export function formToRules(form: RulesForm, before: PracticeRules): PracticeRules {
  return {
    ...before,
    name: form.name,
    firm: form.firm,
    size: number(form.size) ?? NaN,
    day: { startsAt: form.startsAt || null, timeZone: form.timeZone.trim() || null },
    fees: { evaluation: number(form.evaluation), reset: number(form.reset), monthly: number(form.monthly), activation: number(form.activation), refunded: form.refunded },
    stages: form.stages.map((stage) => formToStage(stage, form.timeZone.trim())),
    reminders: form.reminders.split("\n").map((line) => line.trim()).filter(Boolean),
  };
}
