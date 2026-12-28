"use client";

import { AlarmClock, Check, Play, Plus, Smartphone, Square } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/Badge";
import { Field } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Ring } from "@/components/Ring";
import { pressField } from "@/components/shell/press";
import { Steps } from "@/components/Steps";
import { useToast } from "@/components/Toast";
import { useHabitActions } from "@/components/useHabitActions";
import type { InboxDestination } from "@/lib/capture";
import { relativeDay, timeAgo } from "@/lib/dates";
import { countStep, notNeededToday, weekText } from "@/lib/habits";
import { streaksAtRisk } from "@/lib/notifications";
import { CYCLE_MINUTES, formatSleep, GOOD_NIGHT_CYCLES } from "@/lib/sleep";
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
  const [lines, setLines] = useState({ wentWell: journal.wentWell, wentBadly: journal.wentBadly, forTomorrow: journal.forTomorrow });
  const [picks, setPicks] = useState(() => top.tasks.map((task) => task.id));
  const [editingWake, setEditingWake] = useState(false);
  const { shown: notes, sort, picker } = useSorting(inbox.filter((item) => !item.queued));
  const actions = useHabitActions(habits, today);
  const wakeDay = relativeDay(wake.date, today);

  /** What Next saves on this step, if anything. */
  function saveStep(step: number): Promise<ActionResult> | null {
    const changed = (Object.keys(lines) as (keyof typeof lines)[]).some((key) => lines[key].trim() !== journal[key]);
    if (step === 1 && changed) return saveJournal(today, lines);
    if (step === 3 && picks.join() !== top.tasks.map((task) => task.id).join()) return setTopThree(tomorrow, picks);
    if (step === STEPS.length - 1) return finishWindDown();
    return null;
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
  const titles = [none && "No habits today", null, sorted && "Nothing to sort"];
  const subtitles = [none && "Nothing to tick. On to the next one.", null, sorted ? "Anything you capture waits here." : `${notes.length} waiting`, `${picks.length} of ${TOP_MAX} picked`, null];

  const bodies = [
    none ? <Finished key="habits" /> : <HabitStep key="habits" {...actions} />,
    <div key="journal" className="glass flex flex-col gap-4 rounded-panel p-5 desk:grid desk:grid-cols-3 desk:gap-6 desk:p-7">
      {line("wentWell", "What went well", "One line is enough")}
      {line("wentBadly", "What didn’t", "One line is enough")}
      {line("forTomorrow", "For tomorrow", "A note to yourself")}
    </div>,
    <div key="inbox">
      {sorted ? <Finished /> : <SortOne item={notes[0]} now={now} onSort={(to) => sort(notes[0], to)} />}
      {picker}
    </div>,
    <TopPicker key="top" tasks={candidates} today={today} value={picks} onChange={setPicks} />,
    <div key="bed" className="flex flex-col gap-6">
      <div className="py-3 text-center">
        <p className="mono text-[5.25rem] font-medium leading-tight">{wake.wake ?? "--:--"}</p>
        <p className="mt-2 text-sm text-ink-2">
          {wake.wake ? <>{GOOD_NIGHT_CYCLES} cycles · {formatSleep(GOOD_NIGHT_CYCLES * CYCLE_MINUTES)} if you sleep by <span className="mono">{sleepBy(wake.wake, fallAsleepMin, GOOD_NIGHT_CYCLES)}</span></> : "No time set yet"}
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
    <Steps
      label="Wind-down"
      closeHref="/"
      steps={STEPS.map(({ name, title }, index) => ({ name, title: titles[index] || title, subtitle: subtitles[index], body: bodies[index] }))}
      canSkip
      finish="Good night"
      save={saveStep}
      onFinished={() => {
        toast("Good night");
        router.push("/");
      }}
    />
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

/** One note at a time, big, with the places to send it. The next one rises when it's gone. */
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
      <div className="grid grid-cols-6 gap-3">
        {PLACES.map(({ to, label, Icon }) => (
          <button key={to} type="button" onClick={() => onSort(to)} className="row pressable col-span-2 flex min-h-18 flex-col items-center justify-center gap-1.5 rounded-row px-2 text-control font-medium nth-[n+4]:col-span-3">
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
  const [open] = useState(() => new Set(list.filter((habit) => !habit.doneToday && !notNeededToday(habit)).map((habit) => habit.id)));
  const rows = list.filter((habit) => open.has(habit.id));
  const done = list.filter((habit) => !open.has(habit.id) && !notNeededToday(habit));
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
            const detail = [running && "Timer running", amount, habit.weekProgress && weekText(habit.weekProgress, habit.doneToday), !counts && habit.currentStreak > 0 && (notNeededToday(habit) ? "Not needed today" : `${habit.currentStreak}-${habit.streakUnit} streak`)].filter(Boolean).join(" · ");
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
