import { ListRow } from "@/components/ListGroup";
import { Meter } from "@/components/Meter";
import { goalAmount, goalCurrency, goalFigure, goalShort, goalStanding, goalTime, periodName } from "@/lib/goals";
import type { GoalView } from "@/server/services/goals";

export const goalHref = (id: number) => `/grow/goals/${id}`;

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
  return (
    <ListRow
      tall
      href={goalHref(goal.id)}
      title={goal.name}
      subtitle={
        <>
          {named && `${periodName(goal.period, today)} · `}
          {goalLine(goal, today)}
          <GoalMeter goal={goal} className="mb-1 mt-2.5" />
        </>
      }
      after={<span className="mono shrink-0 text-lg font-medium">{goalShort(goal.progress, goal.source)}</span>}
    />
  );
}
