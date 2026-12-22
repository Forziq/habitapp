"use client";

import { ChevronLeft, ChevronRight, FileUp, Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/Button";
import { SectionLabel } from "@/components/Card";
import { ClassChangesRow } from "@/components/ClassChanges";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { ListGroup } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { ClassRow } from "@/components/ScheduleRow";
import { useClock } from "@/components/useClock";
import { dayMonth, fullDate, shortDate, weekdayName } from "@/lib/dates";
import { addDays, startOfWeek } from "@/lib/day";
import { momentOf } from "@/lib/schedule";
import type { ClassItem, ClassOnDay } from "@/server/services/classes";
import { EditClassSheet, NewClassSheet } from "./ClassSheet";
import { WeekGrid } from "./WeekGrid";

type Props = {
  today: string;
  now: number;
  dayEndHour: number;
  /** The Monday of the week on screen. */
  week: string;
  classes: ClassOnDay[];
  series: ClassItem[];
  /** The next class after this week, for an empty one. */
  next: ClassOnDay | null;
};

const WEEKDAY_COUNT = 5;

/** "14–20 Dec", or "28 Dec – 3 Jan" across two months. Another year than today's is named. */
function weekRange(monday: string, today: string): string {
  const sunday = addDays(monday, 6);
  const last = sunday.slice(0, 4) === today.slice(0, 4) ? dayMonth(sunday) : fullDate(sunday);
  return monday.slice(0, 7) === sunday.slice(0, 7) ? `${Number(monday.slice(8))}–${last}` : `${dayMonth(monday)} – ${last}`;
}

export function ClassesView({ today, now, dayEndHour, week, classes, series, next }: Props) {
  const clock = useClock(now, dayEndHour, today);
  const [adding, setAdding] = useState(false);
  const [openedKey, setOpenedKey] = useState<string | null>(null);

  // Another week fades in. The first one is there at once: a fade would hold back the page's main text.
  const [shown, setShown] = useState({ week, changed: false });
  if (shown.week !== week) setShown({ week, changed: true });

  const keyOf = (one: ClassOnDay) => `${one.classId} ${one.plannedDate}`;
  const opened = classes.find((one) => keyOf(one) === openedKey) ?? null;
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i))
    .map((date) => ({ date, classes: classes.filter((one) => one.date === date) }))
    // The weekend only takes up room when something is on.
    .filter((day, i, all) => i < WEEKDAY_COUNT || all.slice(i).some((later) => later.classes.length > 0));

  const current = week === startOfWeek(today);
  const numbers = new Set(classes.map((one) => one.week));
  // Classes can count from different first weeks; then there isn't one number for this one.
  const weekNumber = numbers.size === 1 ? [...numbers][0] : null;
  const range = weekRange(week, today);
  const name = current ? "This week" : week === addDays(startOfWeek(today), 7) ? "Next week" : range;
  const notes = [weekNumber === null ? null : `Week ${weekNumber}`, name === range ? null : range].filter(Boolean).join(" · ");
  const open = (one: ClassOnDay) => setOpenedKey(keyOf(one));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Classes"
        eyebrow="Timetable"
        actions={
          <>
            <IconButton href="/classes/import" label="Import a timetable" icon={<FileUp aria-hidden strokeWidth={1.75} className="size-5" />} />
            <IconButton label="Add class" onClick={() => setAdding(true)} icon={<Plus aria-hidden strokeWidth={1.75} className="size-5" />} />
          </>
        }
        desktopActions={
          <>
            <Button variant="quiet" href="/classes/import">Import</Button>
            <Button onClick={() => setAdding(true)}>
              <Plus aria-hidden strokeWidth={1.75} className="size-5" />
              Add class
            </Button>
          </>
        }
      />

      <ClassChangesRow />

      {series.length === 0 ? (
        <EmptyState title="No classes yet" message="Import your timetable from a link or a file, or add classes one at a time.">
          <Button href="/classes/import">Import</Button>
        </EmptyState>
      ) : (
        <>
          <nav aria-label="Week" className="flex items-center gap-3">
            <IconButton href={`/classes?week=${addDays(week, -7)}`} label="Week before" icon={<ChevronLeft aria-hidden strokeWidth={1.75} className="size-5" />} />
            <div className="min-w-0 flex-1 max-desk:text-center desk:order-last" aria-live="polite">
              <p className="text-head">{name}</p>
              {notes && <p className="text-data text-ink-3">{notes}</p>}
            </div>
            <IconButton href={`/classes?week=${addDays(week, 7)}`} label="Week after" icon={<ChevronRight aria-hidden strokeWidth={1.75} className="size-5" />} />
            {!current && <Button variant="ghost" href="/classes" className="max-desk:hidden">This week</Button>}
          </nav>

          <div key={week} className={shown.changed ? "fade-in" : undefined}>
            <div className="max-desk:hidden">
              <WeekGrid days={days} today={today} time={clock.pastMidnight ? null : clock.time} onOpen={open} />
            </div>
            <div className="space-y-5 desk:hidden">
              {days.filter((day) => day.classes.length > 0).map(({ date, classes: list }) => (
                <section key={date} aria-label={weekdayName(date)} className="space-y-1.5">
                  <div className="flex items-center justify-between px-1">
                    <SectionLabel>{date === today ? `Today · ${weekdayName(date)}` : weekdayName(date)}</SectionLabel>
                    <span className="text-data text-ink-3">{shortDate(date).split(" ").slice(1).join(" ")}</span>
                  </div>
                  <ListGroup label={weekdayName(date)}>
                    {list.map((one, index) => (
                      <ClassRow key={keyOf(one)} item={one} index={index} look="card" moment={momentOf(one, today, clock)} onClick={() => open(one)} />
                    ))}
                  </ListGroup>
                </section>
              ))}
            </div>
            {classes.length === 0 && (
              <div className="desk:mt-4">
                <EmptyState title={current ? "No classes this week" : "No classes in this week"} message={next ? `Next: ${next.title}, ${shortDate(next.date)} at ${next.start}.` : undefined}>
                  {!current && <Button variant="quiet" href="/classes" className="desk:hidden">Go to today</Button>}
                </EmptyState>
              </div>
            )}
          </div>
          {!current && classes.length > 0 && <Button variant="quiet" href="/classes" className="w-full desk:hidden">Back to this week</Button>}
        </>
      )}

      <NewClassSheet open={adding} onClose={() => setAdding(false)} today={today} like={[...series].sort((a, b) => b.id - a.id)[0]} />
      <EditClassSheet one={opened} series={series} onClose={() => setOpenedKey(null)} />
    </div>
  );
}
