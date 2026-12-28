"use client";

import { ArrowUpToLine, Check, Pencil, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useOptimistic, useRef, useState } from "react";
import { Badge } from "@/components/Badge";
import { CountUp } from "@/components/CountUp";
import { Bars } from "@/components/Bars";
import { Button } from "@/components/Button";
import { AfterWrapUp } from "@/components/Calm";
import { Card } from "@/components/Card";
import { IconButton } from "@/components/IconButton";
import { LineChart } from "@/components/LineChart";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Menu } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { Ring } from "@/components/Ring";
import { Section } from "@/components/Section";
import { playPress, pressField } from "@/components/shell/press";
import { TickMark } from "@/components/Tick";
import { useReading } from "@/components/Reading";
import { useToast } from "@/components/Toast";
import { useOpenKey } from "@/components/useSheetDialog";
import { dayMonth, relativeDay } from "@/lib/dates";
import { daysBetween } from "@/lib/day";
import { currentPeriod, goalAmount, goalCurrency, goalFigure, goalHref, goalShort, goalStanding, goalTime, isMonthPeriod, longParts, periodKind, periodName, periodRange, type GoalBar, type GoalStep } from "@/lib/goals";
import { currencySymbol } from "@/lib/money";
import { minorPerUnit, SOL_CURRENCY } from "@/lib/trading";
import { deleteGoal, putGoalFirst, restoreGoal, updateGoal, updateMilestone } from "@/server/actions/goals";
import { completeTask, reopenTask } from "@/server/actions/tasks";
import type { GoalChoices, GoalDetail, MilestoneView } from "@/server/services/goals";
import { GoalSheet, type GoalDraft } from "../../GoalSheet";
import { GoalRow, stepMonth, toCheckText, useGoalLocked } from "../../parts";
import { GoalSteps, StepTick } from "./GoalSteps";

type Props = { today: string; goal: GoalDetail; canGoFirst: boolean; yearGoals: { id: number; name: string; period: string }[]; choices: GoalChoices };

const LOG_SHOWN = 5;

/** One goal: how far, the next thing to do for it, what each month or week brought and what fills it. */
export function GoalScreen({ today, goal, canGoFirst, yearGoals, choices }: Props) {
  const router = useRouter();
  const toast = useToast();
  const { ask } = useReading();
  const [draft, setDraft] = useState<GoalDraft | null>(null);
  const [allSteps, setAllSteps] = useState(false);
  const sheetKey = useOpenKey(draft !== null);
  const halo = useRef<HTMLSpanElement>(null);
  const { id, name, period, source, progress, filledBy, feeds, steps, nextTask, nextStep, milestones, yearGoal, monthGoals } = goal;
  const kind = periodKind(period);
  const ownSteps = source.type === "steps";
  const [ticked, setTicked] = useOptimistic(false);
  const own: GoalDraft = { period, name, source, target: progress.target, yearGoalId: goal.yearGoalId, repeats: goal.repeats, partPeriods: monthGoals.map((one) => one.period) };
  const again = currentPeriod(period, today);
  const over = periodRange(period).to < today;
  const time = goalTime(progress, period, today);
  const locked = useGoalLocked(goal);

  function report(result: { ok: true } | { ok: false; error: string }) {
    if (!result.ok) toast(result.error, { tone: "error" });
    return result.ok;
  }

  async function remove() {
    const result = await deleteGoal(id);
    if (!report(result)) return;
    router.push("/grow");
    toast("Goal deleted", { action: { label: "Undo", onClick: async () => void report(await restoreGoal(id)) } });
  }

  function tick(taskId: number) {
    pressField();
    playPress(halo.current);
    startTransition(async () => {
      setTicked(true);
      const result = await completeTask(taskId);
      if (!result.ok) return void report(result);
      toast("Task done", { action: { label: "Undo", onClick: async () => void report(await reopenTask(taskId)) } });
      ask(result.data.reading);
    });
  }

  function tickStep(step: MilestoneView, done: boolean) {
    if (done) {
      pressField();
      playPress(halo.current);
    }
    startTransition(async () => {
      const result = await updateMilestone(step.id, { done });
      if (report(result) && done) toast("Step done", { action: { label: "Undo", onClick: async () => void report(await updateMilestone(step.id, { done: false })) } });
    });
  }

  function sayReached() {
    pressField();
    playPress(halo.current);
    startTransition(async () => {
      if (report(await updateGoal(id, { reached: true }))) toast("Goal reached", { action: { label: "Undo", onClick: async () => void report(await updateGoal(id, { reached: false })) } });
    });
  }

  const short = goalShort(progress, source);
  const inWords = `${goalFigure(progress.value, source)} of ${goalAmount(progress.target, source)}${ownSteps ? " steps" : ""}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={name}
        back={{ href: "/grow", label: "Goals" }}
        subtitle={[periodName(period, today), goal.repeats && (isMonthPeriod(period) ? "every month" : "every year"), yearGoal && `part of ${yearGoal.name}`].filter(Boolean).join(" · ")}
        actions={
          <>
            <IconButton label="Edit the goal" onClick={() => setDraft({ id, ...own })} icon={<Pencil aria-hidden strokeWidth={1.8} className="size-4.5" />} />
            <Menu
              label="More"
              items={[
                ...(canGoFirst ? [{ label: "Show on Today", icon: ArrowUpToLine, onSelect: async () => void (report(await putGoalFirst(id)) && toast("On Today now")) }] : []),
                { label: "Delete the goal", icon: Trash2, tone: "danger" as const, onSelect: () => void remove() },
              ]}
            />
          </>
        }
      />
      <div className="flex flex-col gap-6 desk:grid desk:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] desk:items-start">
        {/* Phone: the next step comes right after the progress, the log last. */}
        <div className="contents desk:flex desk:min-w-0 desk:flex-col desk:gap-6">
          <Card as="section" hero aria-label="Progress" className="flex flex-col gap-6 p-5 desk:p-8">
            {locked ? <AfterWrapUp className="text-base! self-start" /> : <div className="flex items-center gap-5 desk:gap-8">
              <span className="relative shrink-0">
                <span ref={halo} aria-hidden className="halo pointer-events-none absolute inset-0 rounded-full border-2 border-accent" />
                <Ring node part={progress.part} label={`${name}, ${inWords}`} className="size-32 desk:size-36">
                  <span className={`mono font-medium ${short.length > 5 ? "text-[1.0625rem]" : short.length > 4 ? "text-[1.375rem]" : "text-[1.75rem]"}`}><CountUp text={short} /></span>
                </Ring>
              </span>
              <div className="flex min-w-0 flex-col items-start gap-1.5">
                <p className="text-title">{goalStanding(progress, source)}</p>
                {!short.includes("/") && !ownSteps && progress.state !== "missed" && <p className="text-sm text-ink-2"><span className="mono">{goalFigure(progress.value, source)}</span> of <span className="mono">{goalAmount(progress.target, source)}</span></p>}
                {goal.toCheck > 0 && progress.state !== "done" && <p className="text-sm text-ink-2">{toCheckText(goal.toCheck)}</p>}
                {time && <p className="text-sm text-ink-2">{time}</p>}
              </div>
            </div>}
            {!locked && <Chart goal={goal} today={today} />}
            {filledBy === null ? (
              <div className="flex flex-col items-start gap-3">
                <p className="text-sm text-ink-2">What filled this goal was deleted, so it stands still.</p>
                <Button size="small" variant="quiet" onClick={() => setDraft({ id, ...own })}>Choose something else</Button>
              </div>
            ) : (
              <p className="self-start rounded-tag bg-track px-2 py-1 text-xs font-medium text-ink-2 wrap-anywhere">Fills itself from {filledBy}</p>
            )}
            {ownSteps && progress.state === "done" && (
              <Button size="small" variant="quiet" onClick={() => startTransition(async () => void report(await updateGoal(id, { reached: false })))} className="self-start">Not reached after all</Button>
            )}
            {over && kind === "long" ? progress.state !== "done" && <Button onClick={() => setDraft({ id, ...own })}>Give it more time</Button> : over && (goal.followedBy ? <Button variant="quiet" href={goalHref(goal.followedBy.id)}>Open {periodName(goal.followedBy.period, today)}’s</Button> : <Button onClick={() => setDraft({ ...own, period: again, yearGoalId: null })}>Set it again for {periodName(again, today)}</Button>)}
          </Card>
          {steps.length > 0 && !locked && <div className="max-desk:order-last"><Log steps={steps} goal={goal} today={today} all={allSteps} onAll={() => setAllSteps(true)} /></div>}
        </div>
        <div className="contents desk:flex desk:min-w-0 desk:flex-col desk:gap-6">
          {nextTask && (
            <Section label="Next step">
              <ListGroup label="Next step">
                <ListRow
                  leading={
                    <button type="button" aria-label={`Complete ${nextTask.title}`} disabled={ticked} onClick={() => tick(nextTask.id)} className="-ml-2.5 -mr-1.5 grid size-11 place-items-center rounded-full">
                      <TickMark done={ticked} />
                    </button>
                  }
                  title={nextTask.title}
                  subtitle={nextTask.dueDate && `Due ${relativeDay(nextTask.dueDate, today).replace(/^To/, "to")}`}
                />
              </ListGroup>
            </Section>
          )}
          {nextStep && progress.state !== "done" && (
            <Section label="Next step">
              <ListGroup label="Next step">
                <ListRow leading={<StepTick step={nextStep} onTick={tickStep} />} title={nextStep.name} subtitle={stepMonth(nextStep, today)} />
              </ListGroup>
            </Section>
          )}
          {ownSteps && <GoalSteps goalId={id} today={today} steps={milestones} allDone={progress.target > 0 && progress.value >= progress.target} reached={progress.state === "done"} onTick={tickStep} onReached={sayReached} />}
          {(monthGoals.length > 0 || kind === "long") && (
            <Section
              label={kind === "long" ? "Part of this" : "By month"}
              aside={kind === "long" && !over && <Button variant="ghost" size="small" onClick={() => setDraft({ period: today.slice(0, 7), yearGoalId: id })} className="-my-3 -mr-3"><Plus aria-hidden strokeWidth={2} className="size-4.5" />Add a goal</Button>}
            >
              {monthGoals.length > 0 ? (
                <ListGroup label={kind === "long" ? "Part of this" : "By month"}>{monthGoals.map((one) => <GoalRow key={one.id} goal={one} today={today} named />)}</ListGroup>
              ) : (
                <p className="glass rounded-panel p-5 text-sm text-ink-2">{ownSteps ? "A smaller goal here counts as a step" : "Smaller goals on the way show here"}</p>
              )}
            </Section>
          )}
          {feeds.length > 0 && !locked && (
            <Section label="What fills it">
              <ListGroup label="What fills it">
                {feeds.map((feed, index) => (
                  <ListRow
                    key={index}
                    href={feed.href}
                    title={feed.label}
                    after={feed.done ? <Badge tone="good">Done</Badge> : feed.done === false ? <Badge>Open</Badge> : feed.figure && <span className="shrink-0 text-sm text-ink-2">{feed.figure}</span>}
                  />
                ))}
              </ListGroup>
            </Section>
          )}
        </div>
      </div>
      <GoalSheet key={sheetKey} open={draft !== null} onClose={() => setDraft(null)} today={today} choices={choices} yearGoals={yearGoals} draft={draft ?? own} onAdded={(added) => router.push(goalHref(added))} />
    </div>
  );
}

/** Things as a bar for each month or week, money as a line. */
function Chart({ goal, today }: { goal: GoalDetail; today: string }) {
  const { source, period, progress, steps } = goal;
  const currency = goalCurrency(source);
  const { from, to } = periodRange(period);
  // Steps say when they were ticked in the log. A chart of them would say no more.
  if (progress.state === "ahead" || steps.length === 0 || source.type === "steps") return null;
  if (currency !== null) return <MoneyLine {...{ goal, today, currency, from, to }} />;

  const { bars, target, pace } = progress;
  const monthly = isMonthPeriod(period);
  /** A long goal with a bar for each calendar year. */
  const yearly = periodKind(period) === "long" && bars.length < longParts(period).months;
  // An even share of the target. Under one it says nothing, and a cut-off week has less of it.
  const share = (target / (daysBetween(from, to) + 1)) * (monthly ? 7 : yearly ? 365 : 365 / 12);
  const tick = (bar: GoalBar) => (monthly ? [...new Set([Number(bar.from.slice(8)), Number(bar.to.slice(8))])].join("–") : yearly ? bar.from.slice(0, 4) : periodName(bar.from.slice(0, 7), today).charAt(0));
  const said = bars.filter((bar) => bar.value > 0).map((bar) => `${monthly ? `${dayMonth(bar.from)} to ${dayMonth(bar.to)}` : yearly ? bar.from.slice(0, 4) : periodName(bar.from.slice(0, 7), today)}, ${bar.value}`);
  return (
    <Bars
      height={88}
      className={monthly ? "gap-2" : "gap-1.5"}
      label={`By ${monthly ? "week" : yearly ? "year" : "month"}: ${said.join("; ")}`}
      target={pace !== null && share >= 1 ? share : undefined}
      bars={bars.map((bar) => ({ key: bar.key, value: bar.value, tick: tick(bar), current: bar.current, labelled: true }))}
    />
  );
}

/** "Jun 2029" */
const shortMonth = (date: string) => `${dayMonth(date).replace(/^\d+ /, "")} ${date.slice(0, 4)}`;

/** The total over the period, with an even pace beside it where the goal has one. */
function MoneyLine({ goal: { steps, progress, source, period }, today, currency, from, to }: { goal: GoalDetail; today: string; currency: string; from: string; to: string }) {
  const unit = minorPerUnit(currency);
  const long = periodKind(period) === "long";
  const end = today < to ? today : to;
  const daily = new Map<string, number>();
  for (const { date, amount } of steps) daily.set(date, (daily.get(date) ?? 0) + amount);
  const points: [number, number][] = [[0, 0]];
  let total = 0;
  for (const date of [...daily.keys()].sort()) {
    const day = daysBetween(from, date);
    // Flat until the day something happened.
    if (day > 0) points.push([day, total / unit]);
    total += daily.get(date)!;
    points.push([day + 1, total / unit]);
  }
  const last = daysBetween(from, end) + 1;
  if (points[points.length - 1][0] < last) points.push([last, total / unit]);
  const whole = daysBetween(from, to) + 1;
  const axis = (value: number) => {
    const size = Math.abs(value);
    const text = size >= 1000 ? `${size / 1000}k` : String(size);
    return `${value < 0 ? "−" : ""}${currency === SOL_CURRENCY ? "" : currencySymbol(currency)}${text}`;
  };
  const chart = (width: number, height: number, className: string) => (
    <LineChart
      width={width}
      height={height}
      className={className}
      label={`${goalFigure(progress.value, source)} by ${dayMonth(end)}, of ${goalAmount(progress.target, source)}`}
      from={long ? shortMonth(from) : dayMonth(from)}
      to={long ? shortMonth(to) : dayMonth(to)}
      format={axis}
      lines={[{ points }, { points: [source.type === "pnl" ? [0, progress.target / unit] : [daysBetween(from, progress.start.day), progress.start.value / unit], [whole, progress.target / unit]], dashed: true, name: source.type === "pnl" ? "goal" : "pace" }]}
    />
  );
  return (
    <>
      {chart(320, 170, "desk:hidden")}
      {chart(520, 220, "max-desk:hidden")}
    </>
  );
}

/** What counted, newest first. */
function Log({ steps, goal, today, all, onAll }: { steps: GoalStep[]; goal: GoalDetail; today: string; all: boolean; onAll: () => void }) {
  const counted = goalCurrency(goal.source) === null;
  /** The days are what matters for habits; whose tick it was only when there are several. */
  const byDay = goal.source.type === "habits";
  return (
    <Section label="Log">
      <ListGroup label="Log">
        {(all ? steps : steps.slice(0, LOG_SHOWN)).map((step, index) => (
          <ListRow
            key={index}
            href={step.href}
            chevron={false}
            title={byDay ? relativeDay(step.date, today) : step.label}
            subtitle={byDay ? goal.feeds.length > 1 && step.label : relativeDay(step.date, today)}
            after={counted ? <Check aria-hidden strokeWidth={2} className="size-4.5 shrink-0 text-ok-text" /> : <span className="mono shrink-0 font-medium">{goalFigure(step.amount, goal.source).replace(/^(?=[^−+])/, step.amount > 0 ? "+" : "")}</span>}
          />
        ))}
      </ListGroup>
      {!all && steps.length > LOG_SHOWN && <Button variant="ghost" size="small" onClick={onAll} className="self-start">Show all <span className="mono">{steps.length}</span></Button>}
    </Section>
  );
}
