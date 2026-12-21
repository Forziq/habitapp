"use client";

import { Check, LifeBuoy, Lightbulb, Pause, Play } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { buttonClass } from "@/components/Button";
import { pressField } from "@/components/cockpit/press";
import { useToast } from "@/components/Toast";
import { DEFAULT_PRESET, FOCUS_PRESETS, STUCK_FIXES, type FocusPreset, type StuckReason } from "@/lib/focus";
import { pauseFocus, resumeFocus, startFocus, stopFocus } from "@/server/actions/focus";
import type { ActionResult } from "@/server/actions/result";
import { updateTask } from "@/server/actions/tasks";
import type { FocusState } from "@/server/services/focus";
import type { TaskItem } from "@/server/services/tasks";
import { StuckSheet } from "../tasks/StuckButton";
import { HEADING_ACTION, Section } from "./parts";
import { useFocusClock } from "./useFocusClock";

const DIAL_RADIUS = 80;
const DIAL = 2 * Math.PI * DIAL_RADIUS;
/** More steps than this are only counted, not drawn. */
const MAX_BARS = 8;

const clockText = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

type Props = {
  /** The task to do now, or null when there's none. */
  task: TaskItem | null;
  /** The whole Top 3 is ticked. */
  allDone: boolean;
  focus: FocusState;
  onSwitch: () => void;
  onPickTop: () => void;
  onLowEnergy: () => Promise<{ ok: boolean; error?: string }>;
};

/** One thing, big: the task, its step, and a countdown that starts at five minutes. */
export function NowCard({ task, allDone, focus, onSwitch, onPickTop, onLowEnergy }: Props) {
  const toast = useToast();
  const router = useRouter();
  const [preset, setPreset] = useState<FocusPreset>(DEFAULT_PRESET);
  const [stuck, setStuck] = useState(false);
  const [tip, setTip] = useState<{ taskId: number; reason: StuckReason } | null>(null);
  const [pending, startTransition] = useTransition();
  const { running } = focus;
  const left = useFocusClock(running);
  const total = (running?.preset ?? preset) * 60;
  const seconds = running ? left : total;
  const status = !running ? null : running.paused ? "Paused" : left === 0 ? "Time’s up" : "Running";

  // The server ends a session by itself: say so and fetch it.
  const timeUp = running !== null && !running.paused && left === 0;
  const announced = useRef<number | null>(null);
  useEffect(() => {
    if (!timeUp || !running || announced.current === running.id) return;
    announced.current = running.id;
    toast(`Time’s up · ${running.preset} min of focus counted`);
    router.refresh();
  }, [timeUp, running, toast, router]);

  function run(action: () => Promise<ActionResult>) {
    pressField();
    startTransition(async () => {
      const result = await action();
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  function end() {
    startTransition(async () => {
      const result = await stopFocus();
      if (!result.ok) toast(result.error, { tone: "error" });
      else toast(result.data > 0 ? `${result.data} min of focus counted` : "Under a minute, so nothing was counted");
    });
  }

  const start = () => run(() => startFocus(preset, task?.id ?? null));
  const steps = task?.subtasks ?? [];
  const at = steps.findIndex((step) => !step.done);
  const step = at === -1 ? null : steps[at];
  const title = task?.title ?? (running ? (running.taskTitle ?? "Focus session") : allDone ? "That’s the Top 3 done" : "Nothing picked yet");

  function finishStep() {
    if (!task || !step) return;
    run(() => updateTask(task.id, { subtasks: steps.map((one) => ({ ...one, done: one.done || one.id === step.id })) }));
  }

  const card = "glass glass-strong rounded-[20px] p-5 desk:rounded-[28px] desk:p-8";
  const heading = "text-[1.625rem] font-semibold leading-8 tracking-[-0.02em] text-balance break-words desk:text-[2.375rem] desk:leading-11";
  const action = `${buttonClass()} min-h-12! rounded-xl! text-base! desk:min-h-13! desk:min-w-39 desk:rounded-[14px]! desk:px-5.5!`;

  if (!task && !running) {
    return (
      <Section label="Now" node="filled" className="[grid-area:now]">
        <div className={`${card} flex flex-1 flex-col justify-center gap-1`}>
          <h3 className={heading}>{title}</h3>
          <p className="text-[0.9375rem] text-ink-2 desk:text-base">{allDone ? "Anything else today is a bonus." : "Pick up to three things for today and the first one lands here."}</p>
          <div className="mt-4.5 grid grid-cols-2 gap-3 desk:mt-7 desk:flex">
            <button type="button" onClick={allDone ? onSwitch : onPickTop} className={action}>{allDone ? "Pick another" : "Pick your Top 3"}</button>
            <button type="button" onClick={start} disabled={pending} className={`${action} row pressable text-ink!`}>Just 5 minutes</button>
          </div>
        </div>
      </Section>
    );
  }

  return (
    <Section
      label="Now"
      node="filled"
      className="[grid-area:now]"
      aside={
        <span className="flex items-center gap-2">
          {status && <span className="small-mono text-ink-3">{status}</span>}
          {!running && <button type="button" onClick={onSwitch} className={HEADING_ACTION}>Switch task</button>}
        </span>
      }
    >
      <div data-spine="now" className={`${card} flex flex-1 flex-col desk:grid desk:grid-cols-[minmax(0,1fr)_auto] desk:grid-rows-[1fr_auto_auto_1fr] desk:gap-x-8`}>
        <div className="desk:row-start-2">
          {steps.length > 0 && (
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 desk:mb-3.5 desk:justify-start">
              <span className="small-mono tracking-[0.04em]! text-accent-text">{step ? `STEP ${at + 1} OF ${steps.length}` : `ALL ${steps.length} STEPS DONE`}</span>
              {steps.length <= MAX_BARS && (
                <span aria-hidden className="flex gap-1">
                  {steps.map((one) => <span key={one.id} className={`h-1 w-4.5 rounded-full ${one.done ? "bg-ink-3" : one === step ? "bg-accent" : "bg-track"}`} />)}
                </span>
              )}
            </div>
          )}
          <h3 className={heading}>{title}</h3>
          {step && (
            <div className="mt-1 flex min-h-11 items-center gap-2 desk:mt-2">
              <p className="min-w-0 flex-1 text-[0.9375rem] text-ink-2 desk:flex-none desk:text-base">{step.title}</p>
              <button type="button" onClick={finishStep} disabled={pending} className="-mr-2 flex min-h-11 shrink-0 items-center gap-1 rounded-lg px-2 text-sm font-medium text-accent-text hover:underline">
                <Check aria-hidden strokeWidth={2.4} className="size-4" />
                Step done
              </button>
            </div>
          )}
          {tip && tip.taskId === task?.id && (
            <p role="status" className="fade-in mt-3 flex w-fit items-center gap-2 rounded-[10px] bg-accent-soft px-3 py-2 text-sm">
              <Lightbulb aria-hidden strokeWidth={2} className="size-4 shrink-0 text-accent-text" />
              {STUCK_FIXES[tip.reason]}
            </p>
          )}
        </div>

        <div role="timer" aria-label={`${Math.floor(seconds / 60)} minutes ${seconds % 60} seconds${running ? " left" : ""}`} className="relative mt-4 size-46 self-center desk:col-start-2 desk:row-span-4 desk:row-start-1 desk:mt-0 desk:size-56">
          <svg viewBox="0 0 184 184" aria-hidden className="size-full -rotate-90 overflow-visible">
            <circle cx={92} cy={92} r={DIAL_RADIUS} fill="none" strokeWidth={8} className="stroke-track" />
            <circle cx={92} cy={92} r={DIAL_RADIUS} fill="none" strokeWidth={8} strokeLinecap="round" strokeDasharray={DIAL} strokeDashoffset={DIAL * (1 - seconds / total)} className="paced stroke-accent transition-[stroke-dashoffset]" />
            <g style={{ transform: `rotate(${(seconds / total) * 360}deg)`, transformOrigin: "92px 92px" }} className="paced fill-accent transition-transform">
              <circle cx={172} cy={92} r={12} opacity={0.22} className={running && !running.paused ? "dial-breathe" : ""} />
              <circle cx={172} cy={92} r={6} />
            </g>
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-0.5">
            <span className="mono text-[2.75rem] font-medium leading-12 desk:text-[3.25rem] desk:leading-14">{clockText(seconds)}</span>
            <span className="text-small text-ink-2">{running ? `left of ${running.preset} min` : preset === DEFAULT_PRESET ? "just 5 minutes" : "of focus"}</span>
          </div>
        </div>

        <div className="mt-4.5 flex flex-col gap-3 desk:col-start-1 desk:row-start-3 desk:mt-7">
          {!running && (
            <fieldset className="min-w-0">
              <legend className="sr-only">Minutes</legend>
              <div className="flex justify-center gap-2 desk:justify-start">
                {FOCUS_PRESETS.map((minutes) => (
                  <label
                    key={minutes}
                    className={`grid min-h-11 min-w-14 cursor-pointer place-items-center rounded-xl border font-medium transition-colors duration-fast has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ${
                      minutes === preset ? "border-accent bg-accent-soft text-ink" : "border-line text-ink-2"
                    }`}
                  >
                    <input type="radio" name="focus-preset" checked={minutes === preset} onChange={() => setPreset(minutes)} className="sr-only" />
                    <span className="mono text-sm">{minutes}<span className="sr-only"> minutes</span></span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <div className="grid grid-cols-2 gap-3 desk:flex">
            {!running ? (
              <button type="button" onClick={start} disabled={pending} className={action}>
                <Play aria-hidden fill="currentColor" strokeWidth={0} className="size-4.5" />
                Start
              </button>
            ) : (
              <button type="button" onClick={() => run(running.paused ? resumeFocus : pauseFocus)} disabled={pending || left === 0} className={action}>
                {running.paused ? <Play aria-hidden fill="currentColor" strokeWidth={0} className="size-4.5" /> : <Pause aria-hidden fill="currentColor" strokeWidth={0} className="size-4.5" />}
                {running.paused ? "Resume" : "Pause"}
              </button>
            )}
            {task ? (
              <button type="button" onClick={() => setStuck(true)} className={`${action} row pressable font-medium! text-ink!`}>
                <LifeBuoy aria-hidden strokeWidth={1.8} className="size-4.5" />
                I’m stuck
              </button>
            ) : (
              <button type="button" onClick={end} disabled={pending} className={`${action} row pressable font-medium! text-ink!`}>End</button>
            )}
          </div>
          {task && running?.paused && (
            <button type="button" onClick={end} disabled={pending} className="-mb-3 -mt-1.5 flex min-h-11 items-center self-center rounded-lg px-3 text-sm font-medium text-accent-text hover:underline desk:self-start desk:px-1">
              End session
            </button>
          )}
        </div>
      </div>
      {task && (
        <StuckSheet task={task} open={stuck} onClose={() => setStuck(false)} soft onPicked={(reason) => setTip({ taskId: task.id, reason })} onLowEnergy={onLowEnergy} />
      )}
    </Section>
  );
}
