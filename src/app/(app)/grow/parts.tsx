"use client";

import { useCalm } from "@/components/Calm";
import { ListRow } from "@/components/ListGroup";
import { Meter } from "@/components/Meter";
import { goalAmount, goalCurrency, goalFigure, goalHref, goalShort, goalStanding, goalTime, periodName } from "@/lib/goals";
import { AFTER_WRAP_UP } from "@/lib/trading-calm";
import { monthName } from "@/lib/dates";
import type { GoalView, MilestoneView } from "@/server/services/goals";

/** Whether how far a goal is waits for the trading wrap-up. */
export function useGoalLocked({ withResults }: Pick<GoalView, "withResults">): boolean {
  return useCalm().locked && withResults;
}

/** How far a goal is, with an upright line where today should be. */
export function GoalMeter({ goal: { source, progress }, className }: { goal: GoalView; className?: string }) {
  return <Meter part={progress.part} mark={progress.pace ?? undefined} label={`${goalFigure(progress.value, source)} of ${goalAmount(progress.target, source)}${source.type === "steps" ? " steps" : ""}, ${goalStanding(progress, source).toLowerCase()}`} className={className} />;
}

/** "September 2027", or "Late, by March". */
export const stepMonth = ({ byMonth, late }: Pick<MilestoneView, "byMonth" | "late">, today: string): string | undefined => (byMonth ? `${late ? "Late, by " : ""}${monthName(byMonth, today)}` : undefined);

/** Trades that may count once their rules are marked. */
export const toCheckText = (count: number): string => `${count} ${count === 1 ? "trade" : "trades"} not checked yet`;

/** "2 behind · 10 days left" */
export function goalLine({ source, period, progress, nextStep, toCheck }: GoalView, today: string): string {
  if (source.type === "steps") return [...(nextStep && progress.state !== "done" && progress.state !== "missed" ? [`Next: ${nextStep.name}`, stepMonth(nextStep, today)] : [goalStanding(progress, source), goalTime(progress, period, today)])].filter(Boolean).join(" · ");
  // An ended goal's standing has the figures in it already.
  const money = goalCurrency(source) !== null && progress.state !== "missed" && `${goalFigure(progress.value, source)} of ${goalAmount(progress.target, source)}`;
  return [money, progress.state !== "ahead" && goalStanding(progress, source), progress.state !== "done" && toCheck > 0 && toCheckText(toCheck), goalTime(progress, period, today)].filter(Boolean).join(" · ");
}

export function GoalRow({ goal, today, named }: { goal: GoalView; today: string; /** Says which month or year it's for. */ named?: boolean }) {
  const locked = useGoalLocked(goal);
  return (
    <ListRow
      tall
      href={goalHref(goal.id)}
      title={goal.name}
      subtitle={
        <>
          {named && `${periodName(goal.period, today)} · `}
          {locked ? AFTER_WRAP_UP : goalLine(goal, today)}
          {!locked && <GoalMeter goal={goal} className="mb-1 mt-2.5" />}
        </>
      }
      after={!locked && <span className="mono shrink-0 text-lg font-medium">{goalShort(goal.progress, goal.source)}</span>}
    />
  );
}
