import { CalendarDays, GraduationCap, NotebookPen } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { relativeDay } from "@/lib/dates";
import type { DayClock } from "@/lib/day";
import { momentOf } from "@/lib/schedule";
import type { EventOnDay } from "@/server/services/calendars";
import type { ClassOnDay } from "@/server/services/classes";
import type { AssignmentItem } from "@/server/services/tasks";
import { ROW, RowText, Section } from "./parts";

type Props = {
  today: string;
  clock: DayClock;
  /** Today's, without cancelled ones. */
  classes: ClassOnDay[];
  /** The first one after today. */
  nextClass: ClassOnDay | null;
  assignments: AssignmentItem[];
  onOpenTask: (taskId: number) => void;
  wake: ReactNode;
  trading: ReactNode;
};

/** What's coming: the alarm, the next class, deadlines and, on the phone, trading. */
export function NextUp({ today, clock, classes, nextClass, assignments, onOpenTask, wake, trading }: Props) {
  const next = classes.find((one) => momentOf(one, today, clock) !== "past") ?? nextClass;
  const on = next !== null && momentOf(next, today, clock) === "now";
  return (
    <Section label="Next up">
      <div className={`grid gap-3 ${next ? "grid-cols-2" : ""}`}>
        {wake}
        {next && (
          <Link href="/classes" className="row pressable flex min-w-0 flex-col gap-1 rounded-[14px] p-3.5 desk:rounded-2xl desk:px-4.5 desk:py-4">
            <span className="flex items-center gap-1.5 text-small text-ink-2">
              <GraduationCap aria-hidden strokeWidth={1.8} className="size-[15px]" />
              {on ? "In class until" : "Next class"}
            </span>
            <span className="mono text-[1.75rem] font-medium leading-8.5 desk:text-[1.875rem] desk:leading-9">{on ? next.end : next.start}</span>
            <span className="line-clamp-2 text-xs text-ink-3">{[next.date !== today && relativeDay(next.date, today), next.title].filter(Boolean).join(" · ")}</span>
          </Link>
        )}
      </div>
      {assignments.length > 0 && (
        <ul aria-label="Assignments" className="flex flex-col gap-2">
          {assignments.map(({ task, daysLeft }) => (
            <li key={task.id}>
              <button type="button" onClick={() => onOpenTask(task.id)} className={`${ROW} pressable w-full gap-3! pl-3.5! text-left`}>
                <NotebookPen aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0 text-ink-2" />
                <RowText title={task.title} detail={[task.classModule, daysLeft === 0 ? "due today" : `due ${relativeDay(task.dueDate!, today).replace("Tomorrow", "tomorrow")}`].filter(Boolean).join(" · ")} />
                <span className="shrink-0 text-right leading-tight">
                  <span className="mono text-[1.0625rem] font-medium">{daysLeft}</span>
                  <span className="text-xs text-ink-3"> {daysLeft === 1 ? "day" : "days"}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {trading}
    </Section>
  );
}

/** Things to know that ask for nothing: today's all-day events. Birthdays and lessons join them later. */
export function Quiet({ allDay }: { allDay: EventOnDay[] }) {
  if (allDay.length === 0) return null;
  return (
    <Section label="Quiet">
      <ul className="flex flex-col gap-2">
        {allDay.map((event, index) => (
          <li key={index} className="row flex min-h-13 items-center gap-3 rounded-[14px] px-3.5 desk:min-h-14 desk:rounded-2xl desk:px-4.5">
            <CalendarDays aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0 text-ink-2" />
            <span className="min-w-0 flex-1 truncate text-[0.9375rem]">{event.title}</span>
            <span className="shrink-0 text-sm text-ink-2">all day</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}
