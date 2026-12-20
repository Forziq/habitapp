"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Button } from "@/components/Button";
import { Card, SectionLabel } from "@/components/Card";
import { Field } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import { useToast } from "@/components/Toast";
import { elapsed, useElapsed } from "@/components/useElapsed";
import { DEFAULT_PRESET, FOCUS_PRESETS, type FocusPreset } from "@/lib/focus";
import { startFocus, stopFocus } from "@/server/actions/focus";
import type { FocusState } from "@/server/services/focus";
import type { TaskItem } from "@/server/services/tasks";
import { StuckButton } from "./tasks/StuckButton";

type Props = {
  focus: FocusState;
  /** Open tasks to pick from: today's and overdue ones. */
  tasks: TaskItem[];
  index: number;
};

/** A countdown on a task or on its own. It runs on the server, so it carries on with the app closed. */
export function FocusCard({ focus, tasks, index }: Props) {
  const toast = useToast();
  const [preset, setPreset] = useState<FocusPreset>(DEFAULT_PRESET);
  const [taskId, setTaskId] = useState<number | null>(null);
  const [pending, startTransition] = useTransition();
  const { running, minutesToday } = focus;
  const passed = useElapsed(running?.startedAt ?? null);
  const left = running ? Math.max(0, running.preset * 60_000 - passed) : 0;
  const runningTask = running?.taskId ? tasks.find((t) => t.id === running.taskId) : undefined;
  const open = tasks.filter((t) => !t.completed);
  const router = useRouter();
  const timeUp = running !== null && passed > 0 && left === 0;
  // The server ends it by itself; fetch that once the countdown is over.
  useEffect(() => {
    if (timeUp) router.refresh();
  }, [timeUp, router]);

  function start() {
    startTransition(async () => {
      const result = await startFocus(preset, taskId);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  function stop() {
    startTransition(async () => {
      const result = await stopFocus();
      if (!result.ok) toast(result.error, { tone: "error" });
      else toast(result.data > 0 ? `${result.data} min of focus counted` : "Under a minute, so nothing was counted");
    });
  }

  return (
    <Card as="section" index={index} aria-label="Focus" className="space-y-3.5 p-4">
      <div className="flex items-center justify-between">
        <SectionLabel>Focus</SectionLabel>
        <p className="text-small tabular-nums text-ink-2">{minutesToday} min today</p>
      </div>
      {running ? (
        <div className="space-y-3">
          <div>
            <p className="figure-xl tabular-nums" role="timer" aria-label={`${elapsed(left)} left`}>{elapsed(left)}</p>
            <p className="text-small text-ink-2">{running.taskTitle ? `On “${running.taskTitle}”` : "No task"} · {running.preset} min</p>
          </div>
          <div className="flex gap-2">
            <Button variant="quiet" onClick={stop} disabled={pending} className="flex-1">Stop</Button>
          </div>
          {runningTask && <StuckButton task={runningTask} />}
        </div>
      ) : (
        <div className="space-y-3">
          <SegmentedControl
            name="focus-preset"
            legend="Minutes"
            options={FOCUS_PRESETS.map((value) => ({ value, label: `${value}` }))}
            value={preset}
            onChange={setPreset}
          />
          {open.length > 0 && (
            <Field as="select" id="focus-task" label="Task" value={taskId ?? ""} onChange={(e) => setTaskId(e.target.value ? Number(e.target.value) : null)}>
              <option value="">No task</option>
              {open.map((t) => (
                <option key={t.id} value={t.id}>{t.title}</option>
              ))}
            </Field>
          )}
          <Button onClick={start} disabled={pending} className="w-full">
            {preset === DEFAULT_PRESET ? "Just 5 minutes" : `Focus for ${preset} min`}
          </Button>
        </div>
      )}
    </Card>
  );
}
