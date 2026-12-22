import { Fragment } from "react";
import { KIND_LABELS } from "@/lib/classes";
import type { Moment } from "@/lib/schedule";
import type { ClassOnDay } from "@/server/services/classes";
import { Badge } from "./Badge";
import { ListRow } from "./ListGroup";
import { ToneSquare } from "./TonePicker";

/** "Lab · B-204 · Aoife Byrne". A part that doesn't fit the line moves to the next one whole. */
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
export function Times({ start, end }: { start: string; end: string }) {
  return (
    <span className="mono flex w-11 shrink-0 flex-col text-sm leading-5">
      <span className="sr-only">{`${start} to ${end}`}</span>
      <span aria-hidden className="font-medium">{start}</span>
      <span aria-hidden className="text-[0.8125rem] text-ink-2">{end}</span>
    </span>
  );
}

export function ClassRow({ item, onClick, moment = "later" }: { item: ClassOnDay; onClick: () => void; moment?: Moment }) {
  const cancelled = item.status === "cancelled";
  return (
    <ListRow
      onClick={onClick}
      leading={<Times start={item.start} end={item.end} />}
      title={
        <span className={moment === "past" || cancelled ? "text-ink-2" : ""}>
          <ToneSquare tone={item.colour} className="mr-2 size-2.5" />
          {cancelled ? <s>{item.title}</s> : item.title}
        </span>
      }
      subtitle={<Details parts={classDetails(item)} />}
      trailing={
        <>
          {moment === "now" && !cancelled && <Badge tone="accent">Now</Badge>}
          <StatusBadge status={item.status} />
        </>
      }
    />
  );
}
