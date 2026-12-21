"use client";

import { AlarmClock, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { Field } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Ring } from "@/components/Ring";
import { useToast } from "@/components/Toast";
import { useHabitActions } from "@/components/useHabitActions";
import { relativeDay } from "@/lib/dates";
import { countStep, weekText } from "@/lib/habits";
import { finishWindDown, saveJournal, setTopThree } from "@/server/actions/cockpit";
import type { ActionResult } from "@/server/actions/result";
import type { getWindDownView } from "@/server/queries";
import type { HabitCard } from "@/server/services/habit-stats";
import { TopPicker } from "../cockpit/TopPicker";
import { WakeSheet } from "../cockpit/Wake";
import { InboxItems } from "../inbox/InboxView";

const LINE_MAX = 280;
const TITLES = ["Today’s habits", "Three lines", "Sort the inbox", "Tomorrow’s Top 3", "Bedtime"];

type Props = Awaited<ReturnType<typeof getWindDownView>>;

/** The evening in five small screens. Each one can be skipped. */
export function WindDown({ today, tomorrow, now, habits, journal, inbox, top, candidates, wake, wakeDefault, wakeClass, bedtime }: Props) {
  const toast = useToast();
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [lines, setLines] = useState({ wentWell: journal.wentWell, wentBadly: journal.wentBadly, forTomorrow: journal.forTomorrow });
  const [picks, setPicks] = useState(() => top.tasks.map((task) => task.id));
  const [editingWake, setEditingWake] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const last = step === TITLES.length - 1;
  const wakeDay = relativeDay(wake.date, today);

  function go(to: number) {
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
    if (!last) return go(step + 1);
    toast("Good night");
    router.push("/");
  }

  const line = (key: keyof typeof lines, label: string, placeholder: string) => (
    <Field as="textarea" id={`journal-${key}`} label={label} rows={2} maxLength={LINE_MAX} placeholder={placeholder} value={lines[key]} onChange={(event) => setLines((all) => ({ ...all, [key]: event.target.value }))} />
  );

  const steps: ReactNode[] = [
    <HabitStep key="habits" habits={habits} today={today} />,
    <div key="journal" className="space-y-3.5">
      {line("wentWell", "What went well", "One short line is plenty")}
      {line("wentBadly", "What didn’t", "")}
      {line("forTomorrow", "One thing for tomorrow", "")}
    </div>,
    <InboxItems key="inbox" now={now} items={inbox} />,
    <div key="top" className="space-y-3">
      <p className="text-ink-2">Up to three. The first one is on the Now card when you open the app.</p>
      <TopPicker tasks={candidates} today={today} value={picks} onChange={setPicks} />
    </div>,
    <div key="bed" className="space-y-3">
      <ListGroup label="Alarm">
        <ListRow
          onClick={() => setEditingWake(true)}
          leading={<AlarmClock aria-hidden strokeWidth={1.75} className="size-5 text-ink-2" />}
          title={`Wake-up ${wakeDay.toLowerCase()}`}
          subtitle={bedtime ? `If you fell asleep now: ${bedtime.replace(/^Alarm/, "alarm")}` : "Set a time first, so the alarm knows when"}
          after={<span className="mono font-semibold">{wake.wake ?? "Not set"}</span>}
          disclosure
        />
      </ListGroup>
      <p className="text-ink-2">When you’re in bed, tap <b className="font-semibold text-ink">Bedtime</b> on your Home Screen. It sets the alarm for you.</p>
      <WakeSheet wake={wake} wakeDefault={wakeDefault} wakeClass={wakeClass} day={wakeDay} open={editingWake} onClose={() => setEditingWake(false)} />
    </div>,
  ];

  return (
    <div className="max-w-2xl space-y-5">
      <PageHeader title="Wind down" back={{ href: "/", label: "Today" }} />
      <div className="space-y-2">
        <p className="text-label text-ink-3">Step {step + 1} of {TITLES.length}</p>
        <div aria-hidden className="flex gap-1.5">
          {TITLES.map((title, i) => <span key={title} className={`h-1 flex-1 rounded-full ${i <= step ? "bg-accent" : "bg-track"}`} />)}
        </div>
      </div>
      <section aria-labelledby="wind-down-step" className="space-y-3.5">
        <h2 ref={heading} id="wind-down-step" tabIndex={-1} className="text-title outline-hidden!">{TITLES[step]}</h2>
        {steps[step]}
      </section>
      <div className="flex items-center gap-2 pt-1">
        {step > 0 && <Button variant="quiet" onClick={() => go(step - 1)}>Back</Button>}
        <span className="flex-1" />
        {!last && <Button variant="ghost" onClick={() => go(step + 1)}>Skip</Button>}
        <Button onClick={next} disabled={saving} className="min-w-24">{last ? "Good night" : "Next"}</Button>
      </div>
    </div>
  );
}

/** Today's habits that are still open, then those already done, so a tick can be taken back. */
function HabitStep({ habits, today }: { habits: HabitCard[]; today: string }) {
  const { list, log, toggle } = useHabitActions(habits, today);
  // They keep the order they had on opening the step, so a row never moves under a finger.
  const [order] = useState(() => [...habits].sort((a, b) => Number(a.doneToday) - Number(b.doneToday)).map((habit) => habit.id));
  const rows = [...list].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  if (rows.length === 0) return <EmptyState title="No habits today" message="Nothing was scheduled." />;
  return (
    <ListGroup label="Today’s habits">
      {rows.map((habit) => {
        const counts = habit.type !== "check";
        const running = habit.timerStartedAt !== null;
        const unit = habit.type === "duration" ? "min" : habit.unit;
        const amount = `${habit.todayValue.toLocaleString("en-GB")} / ${habit.target.toLocaleString("en-GB")}${unit ? ` ${unit}` : ""}`;
        const detail = [counts && amount, running && "timer running", habit.weekProgress && weekText(habit.weekProgress, habit.doneToday)].filter(Boolean).join(" · ");
        const label = habit.type === "duration" ? `${running ? "Stop" : "Start"} the timer for ${habit.name}` : `Mark ${habit.name} ${habit.doneToday ? "not done" : "done"}`;
        return (
          <ListRow
            key={habit.id}
            title={<span className="font-medium">{habit.name}</span>}
            subtitle={detail || undefined}
            leading={
              <button type="button" aria-label={label} aria-pressed={habit.type === "duration" ? running : habit.doneToday} onClick={() => toggle(habit)} className="block rounded-full">
                <Ring value={counts ? habit.todayValue : Number(habit.doneToday)} target={counts ? habit.target : 1} emoji={habit.emoji} label={counts ? amount : habit.doneToday ? "Done" : "Not done"} />
              </button>
            }
            trailing={
              counts && (
                <IconButton
                  label={`Increase ${habit.name}`}
                  onClick={() => log(habit, habit.todayValue + (habit.type === "duration" ? 5 : countStep(habit.target)))}
                  icon={<Plus aria-hidden strokeWidth={1.75} className="size-5" />}
                />
              )
            }
          />
        );
      })}
    </ListGroup>
  );
}
