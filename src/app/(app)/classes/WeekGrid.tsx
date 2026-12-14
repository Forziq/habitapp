import { StatusBadge } from "@/components/ScheduleRow";
import { KIND_LABELS, assignLanes } from "@/lib/classes";
import { longDate, weekdayName } from "@/lib/dates";
import type { ClassOnDay } from "@/server/services/classes";

/** An hour fits the title, the details and the lecturer. */
const HOUR_PX = 72;
const FIRST_HOUR = 9;
const LAST_HOUR = 17;
/** Heights in px from which a block has room for a second line, a third, and for all of them. */
const ROOMY = 50;
const THREE_LINES = 70;
const TALL = 110;

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** The room comes first here: a narrow block cuts off the end. */
const gridDetails = ({ room, kind, moduleCode }: ClassOnDay) => [room, kind === "other" ? "" : KIND_LABELS[kind], moduleCode].filter(Boolean).join(" · ");

/** Desktop: the week side by side, every class as long as it lasts. */
export function WeekGrid({ days, today, time, onOpen }: {
  days: { date: string; classes: ClassOnDay[] }[];
  today: string;
  /** The clock, for the line across today. null when today isn't over yet but midnight has passed. */
  time: string | null;
  onOpen: (one: ClassOnDay) => void;
}) {
  const all = days.flatMap((day) => day.classes);
  const first = Math.min(FIRST_HOUR, ...all.map((one) => Math.floor(minutesOf(one.start) / 60)));
  const last = Math.max(LAST_HOUR, ...all.map((one) => Math.ceil(minutesOf(one.end) / 60)));
  const hours = Array.from({ length: last - first }, (_, i) => first + i);
  const height = hours.length * HOUR_PX;
  const top = (clock: string) => (minutesOf(clock) - first * 60) * (HOUR_PX / 60);
  const line = time !== null && time >= `${String(first).padStart(2, "0")}:00` && minutesOf(time) < last * 60 ? top(time) : null;

  return (
    <div className="overflow-hidden rounded-card border border-line bg-surface">
      <div className="flex border-b border-line pl-15">
        {days.map(({ date }) => (
          <h2 key={date} aria-current={date === today ? "date" : undefined} className={`flex flex-1 basis-0 items-baseline gap-2 border-l border-line px-2.5 py-2.5 ${date === today ? "bg-accent-soft text-accent-text" : ""}`}>
            <span className="text-control font-semibold">{weekdayName(date).slice(0, 3)}</span>
            <span className={`text-data ${date === today ? "" : "text-ink-3"}`}>{Number(date.slice(8))}</span>
            <span className="sr-only">{`, ${longDate(date)}${date === today ? ", today" : ""}`}</span>
          </h2>
        ))}
      </div>
      <div className="relative flex pl-15" style={{ height }}>
        {hours.map((hour, i) => (
          <div key={hour} aria-hidden style={{ top: i * HOUR_PX }} className={`absolute inset-x-0 ${i > 0 ? "border-t border-line" : ""}`}>
            <span className="text-tick absolute left-2.5 top-1.5 text-ink-3">{String(hour).padStart(2, "0")}:00</span>
          </div>
        ))}
        {days.map(({ date, classes }) => (
          <ul key={date} aria-label={longDate(date)} className="relative flex-1 basis-0 border-l border-line">
            {assignLanes(classes).map(({ item, lane, lanes }) => {
              const size = top(item.end) - top(item.start);
              const cancelled = item.status === "cancelled";
              const changed = item.status !== "on";
              return (
                <li
                  key={`${item.classId} ${item.plannedDate}`}
                  className="absolute p-0.5"
                  style={{ top: top(item.start), height: Math.max(size, 28), left: `${(lane / lanes) * 100}%`, width: `${100 / lanes}%` }}
                >
                  <button
                    type="button"
                    data-tone={item.colour}
                    onClick={() => onOpen(item)}
                    className={`flex size-full flex-col items-start overflow-hidden rounded-[6px] border border-l-4 border-l-tone px-2 py-1 text-left transition-colors duration-fast hover:border-tone ${
                      cancelled ? "border-dashed border-line-strong bg-surface" : "border-transparent bg-tone-soft"
                    }`}
                  >
                    <span className="sr-only">{`${item.start} to ${item.end}, `}</span>
                    <span className={`text-small w-full shrink-0 font-semibold ${size < TALL ? "truncate" : "line-clamp-2"} ${cancelled ? "text-ink-2 line-through" : ""}`}>{item.title}</span>
                    {changed && size >= ROOMY && <span className="my-0.5 max-w-full shrink-0 overflow-hidden"><StatusBadge status={item.status} /></span>}
                    {changed && size < ROOMY && <span className="sr-only">{`, ${item.status}`}</span>}
                    {(size >= TALL || (size >= ROOMY && !changed)) && <span className="text-small w-full shrink-0 truncate text-ink-2">{gridDetails(item)}</span>}
                    {item.lecturer && (size >= TALL || (size >= THREE_LINES && !changed)) && <span className="text-small w-full shrink-0 truncate text-ink-2">{item.lecturer}</span>}
                    {size >= TALL && <span aria-hidden className="text-data mt-auto w-full shrink-0 truncate text-ink-2">{`${item.start}–${item.end}`}</span>}
                  </button>
                </li>
              );
            })}
            {date === today && line !== null && (
              <li role="presentation" aria-hidden className="pointer-events-none absolute inset-x-0 z-[1] h-0.5 bg-ink" style={{ top: line }}>
                <span className="absolute -left-1 -top-[3px] size-2 rounded-full bg-ink" />
              </li>
            )}
          </ul>
        ))}
      </div>
    </div>
  );
}
