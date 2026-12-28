"use client";

import { Flame, Play, Plus, Square } from "lucide-react";
import Link from "next/link";
import type { ReactNode, RefObject } from "react";
import { Button } from "@/components/Button";
import type { HabitDraft } from "@/components/HabitForm";
import { StreakCount } from "@/components/StreakCount";
import { elapsed, useElapsed } from "@/components/useElapsed";
import { countStep, notNeededToday, weekText } from "@/lib/habits";
import { HEALTH_INFO, type HealthMetric } from "@/lib/health";
import { streakRiskSentence } from "@/lib/notifications";
import type { HabitCard } from "@/server/services/habit-stats";
import { Badge } from "@/components/Badge";
import { HEADING_ACTION, PANEL_NOTE, PANEL_OPEN, PANEL_ROW, PANEL_ROWS, Panel, PanelText, Tick } from "./parts";
import { Ring } from "./Ring";

const STARTERS: HabitDraft[] = [
  { name: "Drink water", type: "count", target: 8, unit: "glasses" },
  { name: "Read 20 pages" },
  { name: "Walk 8,000 steps", type: "count", target: 8000, unit: "steps" },
];

export type HealthFigures = Record<HealthMetric, number | null> | null;

type Props = {
  habits: HabitCard[];
  /** Just ticked: the streak each had before. */
  rewards: ReadonlyMap<number, number>;
  anyHabits: boolean;
  /** Done and due, as the ring counts them. */
  done: number;
  due: number;
  health: HealthFigures;
  /** Habits whose streak ends tonight, once it's late enough to say so. */
  atRisk: HabitCard[];
  dayEndHour: number;
  onToggle: (habit: HabitCard, row: Element) => void;
  onLog: (habit: HabitCard, value: number, row: Element) => void;
  onNew: (initial?: HabitDraft) => void;
  halo: RefObject<HTMLSpanElement | null>;
};

const figure = (value: number) => value.toLocaleString("en-GB");

/** What stands under a habit's name. */
function detailOf(habit: HabitCard, health: HealthFigures, timer: string | null, streakBefore?: number): ReactNode[] {
  const unit = habit.type === "duration" ? "min" : habit.unit;
  const sent = habit.healthMetric && health?.[habit.healthMetric];
  const amount = timer
    ? `Timer ${timer}`
    : habit.fromHealthToday && habit.healthMetric
      ? `${sent ? `${figure(sent)} ${HEALTH_INFO[habit.healthMetric].unit} · ` : ""}from Apple Health`
      : habit.type === "count" || habit.type === "duration"
        ? `${figure(habit.todayValue)} / ${figure(habit.target)}${unit ? ` ${unit}` : ""}`
        : null;
  const week = habit.weekProgress && weekText(habit.weekProgress, habit.doneToday);
  const streak = habit.currentStreak > 0 && <><StreakCount value={habit.currentStreak} from={streakBefore} />-{habit.streakUnit} {habit.streakGroup !== null && "shared "}streak</>;
  if (notNeededToday(habit)) return ["Not needed today"];
  const parts = [amount, week, streak].filter(Boolean);
  return parts.length > 0 ? parts : [habit.schedule === "daily" ? "Daily" : "Due today"];
}

function HabitRow({ habit, streakBefore, health, onToggle, onLog }: { habit: HabitCard; streakBefore?: number } & Pick<Props, "health" | "onToggle" | "onLog">) {
  const running = habit.timerStartedAt !== null;
  const time = useElapsed(habit.timerStartedAt);
  const timed = habit.type === "duration";
  const label = timed ? `${running ? "Stop" : "Start"} the timer for ${habit.name}` : `Mark ${habit.name} ${habit.doneToday ? "not done" : "done"}`;
  const Icon = running ? Square : Play;
  const week = habit.weekProgress;
  return (
    <li className={PANEL_ROW}>
      <Tick
        done={habit.doneToday && !running}
        pressed={timed ? running : habit.doneToday}
        label={label}
        pop={streakBefore !== undefined}
        onPress={(event) => onToggle(habit, event.currentTarget)}
        icon={timed && (running || !habit.doneToday) ? <Icon aria-hidden fill="currentColor" strokeWidth={0} className="size-3.5" /> : undefined}
      />
      <Link href={`/habits/${habit.id}`} className={PANEL_OPEN}>
        <PanelText title={habit.name} detail={detailOf(habit, health, running ? elapsed(time) : null, streakBefore)} quiet={notNeededToday(habit)} />
      </Link>
      {habit.fromHealthToday && habit.doneToday && <Badge tone="good">Auto</Badge>}
      {week && week.target > 0 && (
        <span aria-hidden className="flex shrink-0 gap-[3px]">
          {Array.from({ length: Math.max(week.target, week.done) }, (_, i) => <span key={i} className={`h-1.5 w-3.5 rounded-[2px] ${i < week.done ? "bg-ok" : "bg-track"}`} />)}
        </span>
      )}
      {habit.type === "count" && !habit.fromHealthToday && (
        <button
          type="button"
          aria-label={`Increase ${habit.name}`}
          onClick={(event) => onLog(habit, habit.todayValue + countStep(habit.target), event.currentTarget)}
          className="pressable grid size-11 shrink-0 place-items-center rounded-xl border border-line text-ink-2 desk:size-12"
        >
          <Plus aria-hidden strokeWidth={2} className="size-5" />
        </button>
      )}
    </li>
  );
}

export function Habits({ habits, rewards, anyHabits, done, due, health, atRisk, dayEndHour, onToggle, onLog, onNew, halo }: Props) {
  const risk = atRisk.length > 0 ? streakRiskSentence(atRisk, dayEndHour) : null;
  return (
    <Panel
      label="Habits"
      status={due === 0 ? "None due today" : done === due ? "Day closed" : `${due - done} left`}
      className="cockpit-right max-desk:w-full"
      ring={<Ring spine="habits" index={1} done={done} total={due} label={due === 0 ? "No habits due today" : `Habits: ${done} of ${due} done`} halo={halo} />}
      action={anyHabits && <Link href="/habits" className={HEADING_ACTION}>Manage</Link>}
    >
      {risk && (
        <p role="note" aria-label="Streaks at risk" className={`${PANEL_NOTE} flex items-start gap-2.5 rounded-[14px] bg-warn-soft px-3.5 py-3 text-sm`}>
          <Flame aria-hidden strokeWidth={1.8} className="mt-px size-4.5 shrink-0 text-warn" />
          <span><b className="font-semibold">{risk.lead}</b>{risk.rest}</span>
        </p>
      )}
      {habits.length > 0 ? (
        <ul className={PANEL_ROWS}>
          {habits.map((habit) => <HabitRow key={habit.id} habit={habit} streakBefore={rewards.get(habit.id)} health={health} onToggle={onToggle} onLog={onLog} />)}
        </ul>
      ) : anyHabits ? (
        <p className={`${PANEL_NOTE} rounded-[14px] border border-dashed border-ink-3 p-4 text-ink-2`}>Nothing scheduled today. Enjoy the day off.</p>
      ) : (
        <div className={`${PANEL_NOTE} row flex flex-col items-start gap-3 rounded-[14px] p-5`}>
          <h3 className="text-title">No habits yet</h3>
          <p className="text-sm text-ink-2">Start with one small thing you’ll do every day. You can add more later.</p>
          <Button onClick={() => onNew()}>Add your first habit</Button>
          <div className="flex flex-wrap gap-2">
            {STARTERS.map((starter) => (
              <button key={starter.name} type="button" onClick={() => onNew(starter)} className="min-h-11 rounded-[10px] border border-line px-3 text-sm font-medium text-ink-2 hover:border-accent">
                {starter.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </Panel>
  );
}
