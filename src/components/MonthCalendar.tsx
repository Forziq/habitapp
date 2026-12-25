"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { Card } from "./Card";
import { IconButton } from "./IconButton";
import { fullDate, monthName, weekdayName } from "@/lib/dates";
import { addDays, startOfWeek, type WeekStart } from "@/lib/day";
import { addMonths, monthRange } from "@/lib/money";

const TONES = {
  /** What the trades of a day came to. */
  up: "bg-up-soft",
  down: "bg-down-soft border-down-edge!",
  /** How they were taken. */
  kept: "bg-ok-soft",
  broken: "bg-warn-soft",
  /** From a little to the most of the month. */
  1: "bg-ink/18 text-ink",
  2: "bg-ink/38 text-ink",
  3: "bg-ink/64 text-ground",
  4: "bg-ink text-ground",
  /** Still to come. */
  planned: "border-dashed! border-ink-3!",
  /** Nothing happens on it. */
  closed: "bg-fill",
};

const MARKS: Record<string, string> = { up: "text-up-text", down: "text-down", kept: "text-ok-text", broken: "text-warn" };

export type DayCell = {
  tone?: keyof typeof TONES;
  /** Under the day's number: a short figure or an icon. */
  mark?: ReactNode;
  /** What it says, for screen readers. */
  says: string;
};

/** A month of days that can be pressed, each with its figure. children take the place of the days, e.g. as a list. */
export function MonthCalendar({ month, today, weekStart, title, note, cell, selected, onSelect, onMonth, children }: {
  month: string;
  today: string;
  weekStart: WeekStart;
  /** What the month shows, in a few words. */
  title: ReactNode;
  note: ReactNode;
  cell: (date: string) => DayCell;
  selected: string;
  onSelect: (date: string) => void;
  onMonth: (month: string) => void;
  children?: ReactNode;
}) {
  const { from, to } = monthRange(month);
  const start = startOfWeek(from, weekStart);
  const days: string[] = [];
  for (let date = start; date <= to; date = addDays(date, 1)) days.push(date);
  const previous = addMonths(month, -1);
  const next = addMonths(month, 1);
  const chevron = "size-5";
  return (
    <Card className="flex flex-col gap-1.5 px-[5px] py-3 min-[380px]:px-3 desk:p-5">
      <div className="flex items-center justify-between gap-2">
        <IconButton variant="plain" label={monthName(previous, today)} onClick={() => onMonth(previous)} icon={<ChevronLeft aria-hidden strokeWidth={1.8} className={chevron} />} />
        <div className="min-w-0 text-center">
          <h3 className="font-semibold">{title}</h3>
          <p className="text-small text-ink-2">{note}</p>
        </div>
        <IconButton variant="plain" label={next > today.slice(0, 7) ? "Next month" : monthName(next, today)} disabled={next > today.slice(0, 7)} onClick={() => onMonth(next)} icon={<ChevronRight aria-hidden strokeWidth={1.8} className={chevron} />} />
      </div>
      {children || (
        <div role="group" aria-label={monthName(month, today)} className="grid grid-cols-7">
          {days.slice(0, 7).map((date) => <span key={date} aria-hidden className="mono py-1 text-center text-[0.6875rem] text-ink-3">{weekdayName(date)[0]}</span>)}
          {days.map((date) => {
            if (date < from) return <span key={date} />;
            const { tone, mark, says } = cell(date);
            const chosen = date === selected;
            return (
              <button key={date} type="button" aria-pressed={chosen} onClick={() => onSelect(date)} className="group h-13.5 rounded-field p-0.5 -outline-offset-2 desk:h-17.5 desk:p-[3px]">
                <span className="sr-only">{fullDate(date)}{date === today && ", today"}. {says}</span>
                <span
                  aria-hidden
                  className={`mono flex size-full flex-col items-center justify-center rounded-[10px] border-[1.5px] text-xs leading-[1.2] transition-[scale] duration-fast group-active:scale-[0.96] desk:text-[0.8125rem] ${
                    tone === undefined ? (date > today ? "text-ink-3" : "text-ink-2") : typeof tone === "number" ? "" : "text-ink-2"
                  } ${tone === undefined ? "" : TONES[tone]} ${date === today ? "border-accent" : "border-transparent"} ${chosen ? "outline-2 -outline-offset-1 outline-accent" : ""}`}
                >
                  {Number(date.slice(8))}
                  <span className={`flex min-h-3.5 items-center font-medium tracking-[-0.04em] ${MARKS[tone ?? ""] ?? ""}`}>{mark}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </Card>
  );
}
