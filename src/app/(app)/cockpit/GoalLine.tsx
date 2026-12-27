import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { goalHref, goalShort } from "@/lib/goals";
import { AFTER_WRAP_UP } from "@/lib/trading-calm";
import type { GoalView } from "@/server/services/goals";
import { GoalMeter, goalLine, useGoalLocked } from "../grow/parts";

/** The month's goal: how far it is and where today should be. */
export function GoalLine({ goal, today }: { goal: GoalView; today: string }) {
  const locked = useGoalLocked(goal);
  return (
    <Link href={goalHref(goal.id)} className="row pressable flex min-h-22 items-center gap-3.5 rounded-[14px] p-3.5 desk:rounded-2xl desk:px-4.5">
      <span className="min-w-0 flex-1">
        <span className="text-small block text-ink-2">This month’s goal</span>
        <span className="mt-0.5 flex items-baseline justify-between gap-3">
          <span className="line-clamp-2 min-w-0 font-medium wrap-anywhere">{goal.name}</span>
          {!locked && <span className="mono shrink-0 text-lg font-medium">{goalShort(goal.progress, goal.source)}</span>}
        </span>
        {!locked && <GoalMeter goal={goal} className="my-2.5" />}
        <span className="block text-xs text-ink-2">{locked ? AFTER_WRAP_UP : goalLine(goal, today)}</span>
      </span>
      <ChevronRight aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0 text-ink-3" />
    </Link>
  );
}
