"use client";

import { Check, Copy, ExternalLink, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useState } from "react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Menu } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { dayLabel, instantParts, longDate, timeAgo } from "@/lib/dates";
import { statusWords, whenText, type ParcelEvent } from "@/lib/parcels";
import { deleteParcel, markArrived, markNotArrived, restoreParcel, retryParcel } from "@/server/actions/parcels";
import type { ActionResult } from "@/server/actions/result";
import type { TrackingState } from "@/server/services/parcel-tracking";
import type { ParcelView } from "@/server/services/parcels";
import { ParcelSheet } from "../ParcelSheet";
import { StageLine, useFirstNews } from "../parts";

const EVENTS_SHOWN = 6;

/** One parcel: where it is and when it comes, then the way it came. */
export function ParcelScreen({ today, now, parcel, service }: { today: string; now: number; parcel: ParcelView; service: TrackingState }) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [working, setWorking] = useState(false);
  useFirstNews([parcel], service.on);
  const { id, name, number, courierName, courierUrl, status, reason, tracking, issue, events, checkedAt, deliveredAt, arrivedByHand } = parcel;
  const here = status === "delivered";
  const followed = service.on && (tracking === "on" || tracking === "queued");
  const when = here ? longDate(instantParts(deliveredAt!).date) : status === "out" ? null : whenText(parcel, today);

  async function run(action: () => Promise<ActionResult>, done: () => void) {
    if (working) return;
    setWorking(true);
    const result = await action();
    setWorking(false);
    if (result.ok) done();
    else toast(result.error, { tone: "error" });
  }

  const arrive = () =>
    run(
      () => markArrived(id),
      () => {
        pressField();
        toast("Marked as here", { action: { label: "Undo", onClick: () => void run(() => markNotArrived(id), () => {}) } });
      },
    );

  function remove() {
    startTransition(async () => {
      const result = await deleteParcel(id);
      if (!result.ok) return toast(result.error, { tone: "error" });
      router.push("/track/parcels");
      toast(`${name} deleted`, { action: { label: "Undo", onClick: () => void restoreParcel(id).then((undone) => !undone.ok && toast(undone.error, { tone: "error" })) } });
    });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(number!);
      toast("Number copied");
    } catch {
      toast("Couldn’t copy it. Hold the number to select it.", { tone: "error" });
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={name}
        back={{ href: "/track/parcels", label: "Parcels" }}
        actions={
          <>
            <IconButton label="Edit" onClick={() => setEditing(true)} icon={<Pencil aria-hidden strokeWidth={1.8} className="size-4.5" />} />
            <Menu label="More about this parcel" items={[...(arrivedByHand ? [{ label: "Not here yet", icon: RotateCcw, onSelect: () => void run(() => markNotArrived(id), () => toast("Back on its way")) }] : []), { label: "Delete", icon: Trash2, tone: "danger" as const, onSelect: remove }]} />
          </>
        }
      />
      <div className="flex flex-col gap-6 desk:grid desk:grid-cols-2 desk:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          <Card as="section" hero aria-label="Where it is" className="flex flex-col gap-5 p-5 desk:p-8">
            <div className="flex flex-col gap-1">
              <h2 className="text-[2rem] leading-tight font-semibold tracking-[-0.02em] text-balance desk:text-[2.5rem]">{statusWords(parcel)}</h2>
              {(when || reason) && <p className="text-ink-2">{[reason, when].filter(Boolean).join(" · ")}</p>}
            </div>
            <StageLine parcel={parcel} />
            {!here && <Button working={working} onClick={() => void arrive()} className="self-start max-desk:w-full"><Check aria-hidden strokeWidth={2} className="size-4.5" />It’s here</Button>}
          </Card>
          {issue && !here && (
            <Card as="section" aria-label="Not updating" className="flex flex-col items-start gap-3 p-5">
              <p>{ISSUES[issue]}</p>
              {issue === "quota" ? <Button variant="quiet" size="small" working={working} onClick={() => void run(() => retryParcel(id), () => {})}>Try again</Button> : <Button variant="quiet" size="small" onClick={() => setEditing(true)}>{issue === "courier" ? "Choose the courier" : "Check the number"}</Button>}
            </Card>
          )}
          {number && (
            <ListGroup label="Look it up">
              <ListRow title={<span className="mono text-control">{number}</span>} subtitle={courierName || "Courier not known yet"} trailing={<IconButton label="Copy the number" onClick={() => void copy()} icon={<Copy aria-hidden strokeWidth={1.8} className="size-4.5" />} />} />
              <Outside href={`https://t.17track.net/en#nums=${encodeURIComponent(number)}`}>Look it up on 17TRACK</Outside>
              {courierUrl && <Outside href={courierUrl}>Go to {courierName}</Outside>}
            </ListGroup>
          )}
        </div>
        {(events.length > 0 || followed) && (
          <Section label="Journey" aside={checkedAt && tracking === "on" ? `Checked ${timeAgo(checkedAt, now)}` : undefined}>
            {events.length > 0 ? <Journey events={events} now={now} /> : <p className="glass rounded-panel p-5 text-ink-2">No news from the courier yet.</p>}
          </Section>
        )}
      </div>
      <ParcelSheet open={editing} onClose={() => setEditing(false)} parcel={parcel} />
    </div>
  );
}

const ISSUES = {
  courier: "17TRACK can’t tell which courier has this one.",
  quota: "17TRACK’s parcels are used up, so this one is by hand.",
  number: "17TRACK doesn’t know this number. There may be a typo in it.",
};

function Outside({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <li className="border-t border-line">
      <a href={href} target="_blank" rel="noreferrer" className="flex min-h-14 items-center justify-between gap-3 px-(--row-x) font-medium text-accent -outline-offset-2 hover:bg-row">
        {children}
        <ExternalLink aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0" />
      </a>
    </li>
  );
}

function Journey({ events, now }: { events: ParcelEvent[]; now: number }) {
  const [all, setAll] = useState(false);
  const shown = all ? events : events.slice(0, EVENTS_SHOWN);
  return (
    <Card className="p-5">
      <ol aria-label="Journey, the latest first">
        {shown.map((event, index) => {
          const at = event.at && instantParts(event.at);
          return (
            <li key={`${event.at}-${index}`} className="relative flex gap-4 pb-5 last:pb-0">
              {index < shown.length - 1 && <span aria-hidden className="absolute top-3 bottom-[-0.375rem] left-[5px] w-0.5 bg-track" />}
              <span aria-hidden className={`relative mt-1.5 size-3 shrink-0 rounded-full ${index === 0 ? "bg-ink ring-4 ring-track" : "border-2 border-node bg-surface"}`} />
              <span className="min-w-0">
                <span className={`block wrap-anywhere ${index === 0 ? "font-medium" : ""}`}>{event.text}</span>
                <span className="text-small block text-ink-2">{at && <span className="mono">{dayLabel(at.date, now)} {at.time}</span>}{at && event.place && " · "}{event.place}</span>
              </span>
            </li>
          );
        })}
      </ol>
      {!all && events.length > EVENTS_SHOWN && <Button variant="ghost" size="small" onClick={() => setAll(true)} className="mt-3 -ml-3.5">Show all</Button>}
    </Card>
  );
}
