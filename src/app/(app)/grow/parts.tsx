"use client";

import { useCalm } from "@/components/Calm";
import { ListRow } from "@/components/ListGroup";
import { Meter } from "@/components/Meter";
import { followsLock, goalAmount, goalCurrency, goalFigure, goalHref, goalShort, goalStanding, goalTime, periodName } from "@/lib/goals";
import { AFTER_WRAP_UP } from "@/lib/trading-calm";
import type { GoalView } from "@/server/services/goals";

/** Whether how far a goal is waits for the trading wrap-up. */
export function useGoalLocked({ source }: Pick<GoalView, "source">): boolean {
  return useCalm().locked && followsLock(source);
}

/** How far a goal is, with an upright line where today should be. */
export function GoalMeter({ goal: { source, progress }, className }: { goal: GoalView; className?: string }) {
  return <Meter part={progress.part} mark={progress.pace ?? undefined} label={`${goalFigure(progress.value, source)} of ${goalAmount(progress.target, source)}, ${goalStanding(progress, source).toLowerCase()}`} className={className} />;
}

/** "2 behind · 10 days left" */
export function goalLine({ source, period, progress }: GoalView, today: string): string {
  // An ended goal's standing has the figures in it already.
  const money = goalCurrency(source) !== null && progress.state !== "missed" && `${goalFigure(progress.value, source)} of ${goalAmount(progress.target, source)}`;
  return [money, progress.state !== "ahead" && goalStanding(progress, source), goalTime(progress, period, today)].filter(Boolean).join(" · ");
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
