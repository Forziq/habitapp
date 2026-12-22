"use client";

import { AlarmClock, Check, Play, Plus, Smartphone, Square, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Field } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Ring } from "@/components/Ring";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { useHabitActions } from "@/components/useHabitActions";
import type { InboxDestination } from "@/lib/capture";
import { relativeDay, timeAgo } from "@/lib/dates";
import { countStep, weekText } from "@/lib/habits";
import { streaksAtRisk } from "@/lib/notifications";
import { CYCLE_MINUTES, formatSleep } from "@/lib/sleep";
import { TOP_MAX } from "@/lib/top-three";
import { sleepBy } from "@/lib/your-day";
import { finishWindDown, saveJournal, setTopThree } from "@/server/actions/cockpit";
import type { ActionResult } from "@/server/actions/result";
import type { getWindDownView } from "@/server/queries";
import type { InboxItemView } from "@/server/services/inbox";
import { Tick } from "../cockpit/parts";
import { TopPicker } from "../cockpit/TopPicker";
import { WakeSheet } from "../cockpit/Wake";
import { NotePhoto, PLACES } from "../inbox/InboxView";
import { useSorting } from "../inbox/useSorting";

const LINE_MAX = 280;
/** What a good night is worked out for. */
const CYCLES = 5;
/** The steps by name, and what each asks. */
const STEPS = [
  { name: "Habits", title: "Anything left to tick?" },
  { name: "Three lines", title: "Three lines about today" },
  { name: "Sort the inbox", title: "Where does this go?" },
  { name: "Tomorrow’s Top 3", title: "What matters tomorrow?" },
  { name: "Bedtime", title: "Up at" },
];

type Props = Awaited<ReturnType<typeof getWindDownView>>;

/** The evening in five small screens. Each one can be skipped. */
export function WindDown({ today, tomorrow, now, habits, journal, inbox, top, candidates, wake, wakeDefault, wakeClass, fallAsleepMin }: Props) {
  const toast = useToast();
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [back, setBack] = useState(false);
  /** The first step is there at once; the others slide in. */
  const [moved, setMoved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lines, setLines] = useState({ wentWell: journal.wentWell, wentBadly: journal.wentBadly, forTomorrow: journal.forTomorrow });
  const [picks, setPicks] = useState(() => top.tasks.map((task) => task.id));
  const [editingWake, setEditingWake] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const last = step === STEPS.length - 1;
  const { shown: notes, sort } = useSorting(inbox.filter((item) => !item.queued));
  const actions = useHabitActions(habits, today);
  const wakeDay = relativeDay(wake.date, today);

  function go(to: number) {
    setBack(to < step);
    setMoved(true);
    setStep(to);
    window.scrollTo(0, 0);
    // The new step is read out, and the keyboard starts at its top.
    requestAnimationFrame(() => heading.current?.focus());
  }

  /** What Next saves on this step, if anything. */
  function saveStep(): Promise<ActionResult> | null {
    const changed = (Object.keys(lines) as (keyof typeof lines)[]).some((key) => lines[key].trim() !== journal[key]);
    if (step === 1 && changed) return saveJournal(today, lines);
    if (step === 3 && picks.join() !== top.tasks.map((task) => task.id).join()) return setTopThree(tomorrow, picks);
    if (last) return finishWindDown();
    return null;
  }

  async function next() {
    if (saving) return;
    setSaving(true);
    const result = await saveStep();
    setSaving(false);
    if (result && !result.ok) return toast(result.error, { tone: "error" });
    pressField();
    if (!last) return go(step + 1);
    toast("Good night");
    router.push("/");
  }

  const line = (key: keyof typeof lines, label: string, placeholder: string) => (
    <Field
      as="textarea"
      id={`journal-${key}`}
      label={label}
      rows={2}
      maxLength={LINE_MAX}
      placeholder={placeholder}
      value={lines[key]}
      onChange={(event) => setLines((all) => ({ ...all, [key]: event.target.value }))}
      className="desk:[&_textarea]:min-h-48"
    />
  );

  const none = actions.list.length === 0;
  const sorted = notes.length === 0;
  const title = step === 0 && none ? "No habits today" : step === 2 && sorted ? "Nothing to sort" : STEPS[step].title;
  const subtitle = [none && "Nothing to tick. On to the next one.", null, sorted ? "Anything you capture waits here." : `${notes.length} waiting`, `${picks.length} of ${TOP_MAX} picked`, null][step];

  const steps: ReactNode[] = [
    none ? <Finished key="habits" /> : <HabitStep key="habits" {...actions} />,
    <div key="journal" className="glass flex flex-col gap-4 rounded-panel p-5 desk:grid desk:grid-cols-3 desk:gap-6 desk:p-7">
      {line("wentWell", "What went well", "One line is enough")}
      {line("wentBadly", "What didn’t", "One line is enough")}
      {line("forTomorrow", "For tomorrow", "A note to yourself")}
    </div>,
    sorted ? <Finished key="inbox" /> : <SortOne key="inbox" item={notes[0]} now={now} onSort={(to) => sort(notes[0], to)} />,
    <TopPicker key="top" tasks={candidates} today={today} value={picks} onChange={setPicks} />,
    <div key="bed" className="flex flex-col gap-6">
      <div className="py-3 text-center">
        <p className="mono text-[5.25rem] font-medium leading-tight">{wake.wake ?? "--:--"}</p>
        <p className="mt-2 text-sm text-ink-2">
          {wake.wake ? <>{CYCLES} cycles · {formatSleep(CYCLES * CYCLE_MINUTES)} if you sleep by <span className="mono">{sleepBy(wake.wake, fallAsleepMin, CYCLES)}</span></> : "No time set yet"}
        </p>
      </div>
      <ListGroup label="Alarm">
        <ListRow
          tall
          onClick={() => setEditingWake(true)}
          leading={<span className="grid size-10 place-items-center rounded-field bg-row text-ink-2"><AlarmClock aria-hidden strokeWidth={1.8} className="size-5" /></span>}
          title={`${wake.wake ? "Change" : "Set"} ${wakeDay.toLowerCase()}`}
          subtitle={wakeClass ? <>Class at <span className="mono">{wakeClass}</span></> : "No class that morning"}
          disclosure
        />
      </ListGroup>
      <div className="glass flex min-h-18 items-center gap-4 rounded-panel px-5 py-3">
        <Smartphone aria-hidden strokeWidth={1.8} className="size-6 shrink-0" />
        <p>
          <span className="block font-medium">Tap the Bedtime Shortcut</span>
          <span className="text-small text-ink-2">It sets the alarm on your iPhone</span>
        </p>
      </div>
      <WakeSheet wake={wake} wakeDefault={wakeDefault} wakeClass={wakeClass} day={wakeDay} open={editingWake} onClose={() => setEditingWake(false)} />
    </div>,
  ];

  return (
    <div className="flex min-h-[calc(100dvh-2.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] flex-col gap-5 desk:min-h-0 desk:gap-6">
      <header className="flex items-center justify-between gap-3">
        <p className="eyebrow text-ink-2!">Wind-down · {step + 1} of {STEPS.length}</p>
        <IconButton label="Close" href="/" icon={<X aria-hidden strokeWidth={1.8} className="size-5" />} />
      </header>
      <Thread step={step} />
      <div className="flex flex-1 flex-col gap-5 desk:grid desk:grid-cols-[220px_minmax(0,1fr)] desk:content-start desk:gap-8">
        <ol aria-label="Steps" className="flex flex-col max-desk:hidden">
          {STEPS.map(({ name }, index) => (
            <li key={name} aria-current={index === step ? "step" : undefined} className="relative flex h-12 items-center gap-4">
              {index > 0 && <span aria-hidden className={`absolute -top-6 left-[7px] h-12 w-px ${index <= step ? "bg-ink" : "bg-node"}`} />}
              <StepNode state={index < step ? "done" : index === step ? "current" : "next"} />
              <span className={index === step ? "font-medium" : "text-ink-2"}>{name}</span>
            </li>
          ))}
        </ol>
        <div className="flex min-w-0 flex-1 flex-col gap-5">
          <section key={step} aria-labelledby="wind-down-step" data-back={back ? "" : undefined} className={`flex flex-col gap-5 ${moved ? "step-in" : ""}`}>
            <div>
              <h1 ref={heading} id="wind-down-step" tabIndex={-1} className="text-display outline-hidden!">{title}</h1>
              {subtitle && <p className="mt-1 text-sm text-ink-2">{subtitle}</p>}
            </div>
            {steps[step]}
          </section>
          <div className="mt-auto flex items-center gap-2.5 pt-3 desk:mt-0 desk:justify-end">
            <Button variant="quiet" disabled={step === 0} onClick={() => go(step - 1)}>Back</Button>
            {!last && <Button variant="ghost" onClick={() => go(step + 1)}>Skip</Button>}
            <Button onClick={next} disabled={saving} className="flex-1 desk:max-w-44">{last ? "Good night" : "Next"}</Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function StepNode({ state, className = "" }: { state: "done" | "current" | "next"; className?: string }) {
  const look = { done: "bg-ink", current: "bg-accent ring-4 ring-accent-soft", next: "border-[1.5px] border-node bg-ground" }[state];
  return <span aria-hidden className={`relative size-[15px] shrink-0 rounded-full transition-colors duration-base ${look} ${className}`} />;
}

/** Phone: five nodes on one thread, which fills on the way. */
function Thread({ step }: { step: number }) {
  return (
    <div aria-hidden className="relative flex h-5 items-center justify-between desk:hidden">
      <span className="absolute inset-x-1 top-1/2 h-px bg-edge" />
      <span className="absolute inset-x-1 top-1/2 h-px origin-left bg-ink transition-transform duration-(--page) ease-calm" style={{ transform: `scaleX(${step / (STEPS.length - 1)})` }} />
      {STEPS.map(({ name }, index) => <StepNode key={name} state={index < step ? "done" : index === step ? "current" : "next"} />)}
    </div>
  );
}

/** Nothing to do on this step. */
function Finished() {
  return (
    <div className="grid place-items-center py-14">
      <Ring part={1} label="Done" className="size-32"><Check aria-hidden strokeWidth={2} className="size-9" /></Ring>
    </div>
  );
}

/** One note at a time, big, with four places to send it. The next one rises when it's gone. */
function SortOne({ item, now, onSort }: { item: InboxItemView; now: number; onSort: (to: InboxDestination) => void }) {
  return (
    <div className="flex flex-col gap-4 desk:max-w-160">
      <div key={item.id} className="glass glass-strong step-in flex min-h-60 flex-col justify-between gap-5 rounded-hero p-6">
        <div className="flex flex-col gap-4">
          <p className="text-title line-clamp-6 whitespace-pre-line wrap-anywhere">{item.text || "Photo"}</p>
          <NotePhoto item={item} className="h-32" />
        </div>
        <p className="text-small text-ink-2">Captured {timeAgo(item.createdAt, now)}</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {PLACES.map(({ to, label, Icon }) => (
          <button key={to} type="button" onClick={() => onSort(to)} className="row pressable flex min-h-18 items-center gap-3.5 rounded-row px-5 text-left font-medium">
            <Icon aria-hidden strokeWidth={1.8} className="size-5.5" />
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Today's habits that are still open; the ones already done fold into a line. */
function HabitStep({ list, log, toggle }: ReturnType<typeof useHabitActions>) {
  // What was open on opening the step stays in the list, so a row never moves under a finger and a tick can be taken back.
  const [open] = useState(() => new Set(list.filter((habit) => !habit.doneToday).map((habit) => habit.id)));
  const rows = list.filter((habit) => open.has(habit.id));
  const done = list.filter((habit) => !open.has(habit.id));
  const atRisk = new Set(streaksAtRisk(list).map((habit) => habit.id));
  return (
    <>
      {rows.length > 0 && (
        <ListGroup label="Today’s habits">
          {rows.map((habit) => {
            const timed = habit.type === "duration";
            const counts = timed || habit.type === "count";
            const running = habit.timerStartedAt !== null;
            const unit = timed ? "min" : habit.unit;
            const amount = counts && `${habit.todayValue.toLocaleString("en-GB")} of ${habit.target.toLocaleString("en-GB")}${unit ? ` ${unit}` : ""}`;
            const detail = [running && "Timer running", amount, habit.weekProgress && weekText(habit.weekProgress, habit.doneToday), !counts && habit.currentStreak > 0 && `${habit.currentStreak}-${habit.streakUnit} streak`].filter(Boolean).join(" · ");
            return (
              <ListRow
                key={habit.id}
                tall
                title={habit.name}
                subtitle={detail || undefined}
                leading={
                  <span className="-ml-2 block">
                    <Tick
                      done={habit.doneToday && !running}
                      pressed={timed ? running : habit.doneToday}
                      label={timed ? `${running ? "Stop" : "Start"} the timer for ${habit.name}` : `Mark ${habit.name} ${habit.doneToday ? "not done" : "done"}`}
                      icon={timed && (running || !habit.doneToday) ? running ? <Square aria-hidden fill="currentColor" strokeWidth={0} className="size-3" /> : <Play aria-hidden fill="currentColor" strokeWidth={0} className="size-3" /> : undefined}
                      onPress={() => {
                        if (!habit.doneToday) pressField();
                        toggle(habit);
                      }}
                    />
                  </span>
                }
                trailing={
                  <>
                    {atRisk.has(habit.id) && <Badge tone="warn">At risk</Badge>}
                    {counts && !habit.doneToday && (
                      <IconButton label={`Increase ${habit.name}`} onClick={() => log(habit, habit.todayValue + (timed ? 5 : countStep(habit.target)))} icon={<Plus aria-hidden strokeWidth={1.8} className="size-5" />} />
                    )}
                  </>
                }
              />
            );
          })}
        </ListGroup>
      )}
      {done.length > 0 && (
        <p className="flex items-start gap-2.5 text-sm text-ink-2">
          <Check aria-hidden strokeWidth={2.4} className="mt-0.5 size-4 shrink-0 text-ok" />
          {done.length} already done: {done.map((habit) => habit.name).join(", ")}
        </p>
      )}
    </>
  );
}
