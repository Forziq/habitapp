"use client";

import { ChevronLeft, ChevronRight, Download, GraduationCap, Plus, TreePalm, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { ClassChangesRow } from "@/components/ClassChanges";
import { DayBar } from "@/components/DayBar";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { ListGroup } from "@/components/ListGroup";
import { Menu } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { ClassRow, Details, StatusBadge, classDetails } from "@/components/ScheduleRow";
import { Section } from "@/components/Section";
import { ToneSquare } from "@/components/TonePicker";
import { useClock } from "@/components/useClock";
import { dayMonth, fullDate, hoursAndMinutes, shortDate, weekdayName } from "@/lib/dates";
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
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [openedKey, setOpenedKey] = useState<string | null>(null);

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
  const title = weekNumber === null ? range : `Week ${weekNumber}`;
  const open = (one: ClassOnDay) => setOpenedKey(keyOf(one));

  // What's on now stands on its own, big, and the rest of today comes right under it.
  const moment = (one: ClassOnDay) => momentOf(one, today, clock);
  const running = classes.find((one) => one.status !== "cancelled" && one.date === today && moment(one) === "now") ?? null;
  const sections = days
    .filter((day) => day.classes.length > 0)
    .map(({ date, classes: list }) => ({ date, list: list.filter((one) => one !== running) }))
    .filter(({ list }) => list.length > 0);
  const ordered = [...sections.filter(({ date }) => date === today), ...sections.filter(({ date }) => date !== today)];

  const before = <IconButton href={`/classes?week=${addDays(week, -7)}`} label="Week before" icon={<ChevronLeft aria-hidden strokeWidth={1.8} className="size-5" />} />;
  const after = <IconButton href={`/classes?week=${addDays(week, 7)}`} label="Week after" icon={<ChevronRight aria-hidden strokeWidth={1.8} className="size-5" />} />;
  const none = series.length === 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={none ? "Classes" : title}
        phoneTitle="Classes"
        back={{ href: "/track", label: "Track" }}
        subtitle={!none && title !== range && <span className="max-desk:hidden">{range}</span>}
        actions={
          <>
            <IconButton label="Add class" onClick={() => setAdding(true)} icon={<Plus aria-hidden strokeWidth={1.8} className="size-5" />} />
            <Menu
              label="More"
              items={[
                ...(current ? [] : [{ label: "Back to this week", icon: Undo2, onSelect: () => router.push("/classes") }]),
                { label: "Import a timetable", icon: Download, onSelect: () => router.push("/classes/import") },
              ]}
            />
          </>
        }
        desktopActions={
          <>
            {!none && (
              <nav aria-label="Week" className="flex gap-3">
                {before}
                <Button variant="quiet" size="small" href="/classes">This week</Button>
                {after}
              </nav>
            )}
            <Button variant="quiet" size="small" href="/classes/import">
              <Download aria-hidden strokeWidth={1.8} className="size-4.5" />
              Import
            </Button>
            <Button size="small" onClick={() => setAdding(true)}>
              <Plus aria-hidden strokeWidth={1.8} className="size-4.5" />
              Add class
            </Button>
          </>
        }
      />

      {!none && (
        <nav aria-label="Week" className="flex items-center gap-3 desk:hidden">
          {before}
          <div className="min-w-0 flex-1 text-center" aria-live="polite">
            <p className="font-medium">{title}</p>
            {title !== range && <p className="text-small text-ink-2">{range}</p>}
          </div>
          {after}
        </nav>
      )}

      <ClassChangesRow />

      {none ? (
        <EmptyState icon={GraduationCap} title="No classes yet">
          <Button href="/classes/import">
            <Download aria-hidden strokeWidth={1.8} className="size-5" />
            Import a timetable
          </Button>
          <Button variant="ghost" onClick={() => setAdding(true)}>Add one by hand</Button>
        </EmptyState>
      ) : classes.length === 0 ? (
        <EmptyState
          icon={TreePalm}
          title={current ? "No classes this week" : "No classes in this week"}
          message={next ? <>Next is {next.title}, {shortDate(next.date)} at <span className="mono">{next.start}</span></> : undefined}
        >
          {next && <Button variant="quiet" href={`/classes?week=${startOfWeek(next.date)}`}>Go to that week</Button>}
        </EmptyState>
      ) : (
        <>
          <div className="max-desk:hidden">
            <WeekGrid days={days} today={today} time={clock.pastMidnight ? null : clock.time} onOpen={open} />
          </div>
          <div className="flex flex-col gap-6 desk:hidden">
            {running && <NowCard one={running} time={clock.time} onOpen={() => open(running)} />}
            {ordered.map(({ date, list }) => {
              const name = date === today ? (list.some((one) => moment(one) === "past") || !running ? "Today" : "Later today") : weekdayName(date);
              return (
                <Section key={date} label={weekdayName(date)} title={date === today ? name : `${name} ${Number(date.slice(8))}`} node={date === today ? "filled" : "open"}>
                  <ListGroup label={weekdayName(date)}>
                    {list.map((one) => <ClassRow key={keyOf(one)} item={one} moment={moment(one)} onClick={() => open(one)} />)}
                  </ListGroup>
                </Section>
              );
            })}
          </div>
        </>
      )}

      <NewClassSheet open={adding} onClose={() => setAdding(false)} today={today} like={[...series].sort((a, b) => b.id - a.id)[0]} />
      <EditClassSheet one={opened} series={series} onClose={() => setOpenedKey(null)} />
    </div>
  );
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** The class Egor is in, with how far along it is. */
function NowCard({ one, time, onOpen }: { one: ClassOnDay; time: string; onOpen: () => void }) {
  const [start, end, at] = [one.start, one.end, time].map(minutesOf);
  const left = hoursAndMinutes(end - at);
  return (
    <button type="button" onClick={onOpen} className="glass glass-strong pressable flex flex-col gap-3 rounded-hero p-5 text-left">
      <span className="flex w-full items-center justify-between gap-3">
        <Badge tone="accent">Now</Badge>
        <span className="flex items-center gap-2">
          <StatusBadge status={one.status} />
          {one.room && <span className="mono text-sm text-ink-2">{one.room}</span>}
        </span>
      </span>
      <span>
        <span className="text-title flex items-center gap-2.5"><ToneSquare tone={one.colour} className="size-4 rounded-[5px]!" />{one.title}</span>
        <span className="mt-1 block text-sm text-ink-2"><Details parts={classDetails({ ...one, room: "" })} /></span>
      </span>
      <span className="w-full">
        <DayBar current fraction={(at - start) / (end - start)} label={`${left} left`} />
        <span className="mt-2 flex items-baseline justify-between text-sm">
          <span className="mono">{one.start}</span>
          <span className="text-small text-ink-2">{left} left</span>
          <span className="mono">{one.end}</span>
        </span>
      </span>
    </button>
  );
}
