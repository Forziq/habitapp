import { Fragment, type ReactNode } from "react";
import { KIND_LABELS, type Tone } from "@/lib/classes";
import type { Moment } from "@/lib/schedule";
import type { EventOnDay } from "@/server/services/calendars";
import type { ClassOnDay } from "@/server/services/classes";
import { Badge } from "./Badge";
import { ListRow, type GroupLook } from "./ListGroup";

/** The 4 px line in a module's or calendar's colour. The words next to it say the same. */
export function ToneBar({ tone, className = "h-9" }: { tone: Tone; className?: string }) {
  return <span aria-hidden data-tone={tone} className={`block w-1 shrink-0 rounded-[2px] bg-tone ${className}`} />;
}

/** "CMPU2007 · Lab · B-204 · Aoife Byrne". A part that doesn't fit the line moves to the next one whole. */
export function Details({ parts }: { parts: string[] }) {
  return parts.filter(Boolean).map((part, index) => (
    <Fragment key={index}>
      {index > 0 && " · "}
      <span className="inline-block max-w-full">{part}</span>
    </Fragment>
  ));
}

export const classDetails = ({ moduleCode, kind, room, lecturer }: Pick<ClassOnDay, "moduleCode" | "kind" | "room" | "lecturer">) => [moduleCode, kind === "other" ? "" : KIND_LABELS[kind], room, lecturer];

export function StatusBadge({ status }: { status: ClassOnDay["status"] }) {
  if (status === "on") return null;
  return status === "cancelled" ? <Badge tone="danger">Cancelled</Badge> : <Badge tone="warn">Changed</Badge>;
}

/** Start above end, in the figure face. */
function Times({ start, end }: { start: string | null; end: string | null }) {
  const first = start ?? (end ? "…" : "All");
  const second = end ?? (start ? "…" : "day");
  const spoken = start && end ? `${start} to ${end}` : start ? `from ${start}` : end ? `until ${end}` : "all day";
  return (
    <span className="text-data flex w-11 flex-col">
      <span className="sr-only">{spoken}</span>
      <span aria-hidden className="text-ink">{first}</span>
      <span aria-hidden className="text-ink-3">{second}</span>
    </span>
  );
}

type RowProps = { start: string | null; end: string | null; tone: Tone; title: ReactNode; details: string[]; trailing?: ReactNode; moment?: Moment; index?: number; look?: GroupLook; onClick?: () => void };

function ScheduleRow({ start, end, tone, title, details, trailing, moment = "later", index, look = "inset", onClick }: RowProps) {
  return (
    <ListRow
      look={look}
      index={index}
      onClick={onClick}
      leading={
        <span className="flex items-center gap-3">
          <Times start={start} end={end} />
          <ToneBar tone={tone} />
        </span>
      }
      title={<span className={moment === "past" ? "text-ink-2" : "font-medium"}>{title}</span>}
      subtitle={<Details parts={details} />}
      trailing={
        <>
          {moment === "now" && <Badge tone="accent">Now</Badge>}
          {trailing}
        </>
      }
    />
  );
}

export function ClassRow({ item, onClick, ...rest }: { item: ClassOnDay; onClick: () => void; moment?: Moment; index?: number; look?: GroupLook }) {
  const cancelled = item.status === "cancelled";
  return (
    <ScheduleRow
      {...rest}
      moment={cancelled ? "past" : rest.moment}
      start={item.start}
      end={item.end}
      tone={item.colour}
      title={cancelled ? <s>{item.title}</s> : item.title}
      details={classDetails(item)}
      trailing={item.status !== "on" && <StatusBadge status={item.status} />}
      onClick={onClick}
    />
  );
}

/** Read-only: it lives in someone else's calendar. */
export function EventRow({ event, ...rest }: { event: EventOnDay; moment?: Moment; index?: number; look?: GroupLook }) {
  return (
    <ScheduleRow {...rest} start={event.start} end={event.end} tone={event.colour} title={event.title} details={[event.calendar, event.location]} />
  );
}
