import { KIND_LABELS, assignLanes } from "@/lib/classes";
import { longDate, weekdayName } from "@/lib/dates";
import type { ClassOnDay } from "@/server/services/classes";

/** An hour fits the title, the details and the lecturer. */
const HOUR_PX = 74;
const FIRST_HOUR = 9;
const LAST_HOUR = 17;
/** Heights in px from which a block has room for a second line, a third, and for all of them. */
const ROOMY = 56;
const THREE_LINES = 72;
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
    <div className="glass rounded-panel px-6 pb-6 pt-4">
      <div className="flex gap-2.5 pl-14">
        {days.map(({ date }) => (
          <h2 key={date} aria-current={date === today ? "date" : undefined} className={`flex-1 basis-0 py-2.5 text-sm font-medium ${date === today ? "text-accent" : "text-ink-2"}`}>
            <span aria-hidden>{`${weekdayName(date).slice(0, 3)} ${Number(date.slice(8))}${date === today ? " · today" : ""}`}</span>
            <span className="sr-only">{`${longDate(date)}${date === today ? ", today" : ""}`}</span>
          </h2>
        ))}
      </div>
      <div className="relative mt-2 flex gap-2.5 pl-14" style={{ height }}>
        {hours.map((hour, i) => (
          <div key={hour} aria-hidden style={{ top: i * HOUR_PX }} className="absolute inset-x-0 flex items-center gap-3">
            <span className="text-tick w-11 -translate-y-1/2 text-ink-3">{String(hour).padStart(2, "0")}:00</span>
            <span className="absolute left-14 right-0 top-0 border-t border-line" />
          </div>
        ))}
        {days.map(({ date, classes }) => (
          <ul key={date} aria-label={longDate(date)} className={`relative flex-1 basis-0 ${date === today ? "rounded-field bg-row" : ""}`}>
            {assignLanes(classes).map(({ item, lane, lanes }) => {
              const size = top(item.end) - top(item.start);
              const cancelled = item.status === "cancelled";
              const changed = item.status !== "on";
              return (
                <li
                  key={`${item.classId} ${item.plannedDate}`}
                  className="absolute z-[1] p-[3px]"
                  style={{ top: top(item.start), height: Math.max(size, 28), left: `${(lane / lanes) * 100}%`, width: `${100 / lanes}%` }}
                >
                  <button
                    type="button"
                    data-tone={item.colour}
                    onClick={() => onOpen(item)}
                    className={`flex size-full flex-col items-start overflow-hidden rounded-field border px-2.5 py-2 text-left transition-colors duration-fast ${
                      cancelled ? "border-dashed border-ink-3" : "border-tone/50 bg-[color-mix(in_srgb,var(--tone)_16%,var(--surface))] hover:border-tone"
                    }`}
                  >
                    <span className="sr-only">{`${item.start} to ${item.end}, `}</span>
                    <span className={`text-sm w-full shrink-0 font-medium ${size < TALL ? "truncate" : "line-clamp-2"} ${cancelled ? "text-ink-2 line-through" : ""}`}><span aria-hidden className="mr-1.5 inline-block size-2.5 rounded-[3px] bg-tone" />{item.title}</span>
                    {changed && size >= ROOMY && <span className="my-0.5 max-w-full shrink-0 overflow-hidden"><span className={`text-xs font-medium ${cancelled ? "text-danger" : "text-warn"}`}>{cancelled ? "Cancelled" : "Changed"}</span></span>}
                    {changed && size < ROOMY && <span className="sr-only">{`, ${item.status}`}</span>}
                    {(size >= TALL || (size >= ROOMY && !changed)) && <span className="text-small w-full shrink-0 truncate text-ink-2">{gridDetails(item)}</span>}
                    {item.lecturer && (size >= TALL || (size >= THREE_LINES && !changed)) && <span className="text-small w-full shrink-0 truncate text-ink-2">{item.lecturer}</span>}
                    {size >= TALL && <span aria-hidden className="text-data mt-auto w-full shrink-0 truncate text-ink-2">{`${item.start}–${item.end}`}</span>}
                  </button>
                </li>
              );
            })}
            {date === today && line !== null && (
              <li role="presentation" aria-hidden className="pointer-events-none absolute -inset-x-1 h-0.5 bg-accent" style={{ top: line }}>
                <span className="absolute -left-2 -top-[5px] size-3 rounded-full border-2 border-accent bg-surface ring-4 ring-accent-soft" />
              </li>
            )}
          </ul>
        ))}
      </div>
    </div>
  );
}
