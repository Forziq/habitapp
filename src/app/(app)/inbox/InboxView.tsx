"use client";

import { Check, Trash2 } from "lucide-react";
import { startTransition, useOptimistic, useState } from "react";
import { Button } from "@/components/Button";
import { SectionLabel } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { ListGroup } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { useToast } from "@/components/Toast";
import { DESTINATION_LABELS, type InboxDestination } from "@/lib/capture";
import { timeAgo } from "@/lib/dates";
import { cancelInboxSort, queueInboxSort, restoreInboxItem, sortInboxItem } from "@/server/actions/capture";
import type { InboxItemView } from "@/server/services/inbox";


const SORT_BUTTON = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-control bg-raised px-3 text-small font-semibold text-ink transition-colors duration-fast hover:bg-line";
const NONE: ReadonlySet<number> = new Set();

/** Captured notes, one tap each to sort, or a few picked and queued for Claude. */
export function InboxItems({ now, items }: { now: number; items: InboxItemView[] }) {
  const toast = useToast();
  const [selected, setSelected] = useState<ReadonlySet<number>>(NONE);
  const [hidden, hide] = useOptimistic(NONE, (ids, id: number) => new Set(ids).add(id));
  const [busy, setBusy] = useState(false);
  const shown = items.filter((item) => !hidden.has(item.id));
  const picked = shown.filter((item) => selected.has(item.id) && !item.queued);

  function toggle(id: number) {
    setSelected((ids) => {
      const next = new Set(ids);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function sort(item: InboxItemView, destination: InboxDestination) {
    startTransition(async () => {
      hide(item.id);
      const result = await sortInboxItem(item.id, destination);
      if (!result.ok) {
        toast(result.error, { tone: "error" });
        return;
      }
      setSelected((ids) => {
        const next = new Set(ids);
        next.delete(item.id);
        return next;
      });
      if (destination === "deleted") {
        toast("Deleted", {
          action: {
            label: "Undo",
            onClick: async () => {
              const undone = await restoreInboxItem(item.id);
              if (!undone.ok) toast(undone.error, { tone: "error" });
            },
          },
        });
      } else if (destination === "task") toast(`Added task “${result.data.taskTitle}”`);
      else toast(`Kept as ${DESTINATION_LABELS[destination].toLowerCase()}`);
    });
  }

  async function queue() {
    if (picked.length === 0 || busy) return;
    setBusy(true);
    const result = await queueInboxSort(picked.map((item) => item.id));
    setBusy(false);
    if (!result.ok) {
      toast(result.error, { tone: "error" });
      return;
    }
    setSelected(NONE);
    toast(picked.length === 1 ? "Queued for Claude" : `${picked.length} queued for Claude`);
  }

  async function cancel(item: InboxItemView) {
    const result = await cancelInboxSort(item.id);
    if (!result.ok) toast(result.error, { tone: "error" });
  }

  return (
    <>
      {picked.length > 0 && (
        <div className="flex items-center gap-3 rounded-card bg-accent-soft p-2 pl-3.5">
          <p className="text-small flex-1 text-ink-2">Claude sorts them when you ask it to do the AI tasks.</p>
          <Button onClick={queue} disabled={busy}>
            Queue {picked.length} for Claude
          </Button>
        </div>
      )}
      {shown.length === 0 ? (
        <EmptyState title="Nothing to sort" message="Anything you capture with + waits here until you sort it." />
      ) : (
        <ListGroup label="To sort">
          {shown.map((item) => (
            <li key={item.id} className={`border-t border-line px-3.5 py-2.5 first:border-t-0 ${item.queued ? "bg-accent-soft" : ""}`}>
              <div className="flex items-start gap-2">
                {!item.queued && (
                  <label className="relative -ml-2 flex size-11 shrink-0 cursor-pointer items-center justify-center">
                    <span className="sr-only">Pick for Claude</span>
                    <input
                      type="checkbox"
                      checked={selected.has(item.id)}
                      onChange={() => toggle(item.id)}
                      className="peer absolute inset-0 z-10 size-full cursor-pointer opacity-0"
                    />
                    <span
                      aria-hidden
                      className="flex size-5 items-center justify-center rounded-[5px] border-[1.5px] border-line-strong text-on-accent peer-checked:border-accent peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent"
                    >
                      {selected.has(item.id) && <Check strokeWidth={2.5} className="size-3.5" />}
                    </span>
                  </label>
                )}
                <div className="min-w-0 flex-1 py-2.5">
                  <p className="line-clamp-4 whitespace-pre-line break-words">{item.text}</p>
                  {item.photo && (
                    <a href={item.photo.full} target="_blank" rel="noreferrer" className="mt-2 block w-fit">
                      {/* Signed links change every few minutes, so next/image can't cache them. */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={item.photo.thumb} alt="Photo, open full size" loading="lazy" className="h-28 rounded-control border border-line object-cover" />
                    </a>
                  )}
                  <p className="text-small mt-0.5 text-ink-2">
                    {timeAgo(item.createdAt, now)}
                    {item.queued && <span className="font-semibold text-accent-text"> · Queued for Claude</span>}
                  </p>
                </div>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <button type="button" onClick={() => sort(item, "task")} className={SORT_BUTTON}>
                  <Check aria-hidden strokeWidth={2} className="size-4" />
                  To task
                </button>
                <button type="button" onClick={() => sort(item, "trade_note")} className={SORT_BUTTON}>
                  Trade note
                </button>
                <button type="button" onClick={() => sort(item, "brain")} className={SORT_BUTTON}>
                  Brain
                </button>
                <button type="button" onClick={() => sort(item, "deleted")} aria-label="Delete" className={`${SORT_BUTTON} min-w-11 text-danger`}>
                  <Trash2 aria-hidden strokeWidth={1.75} className="size-4" />
                </button>
                {item.queued && (
                  <button type="button" onClick={() => cancel(item)} className={`${SORT_BUTTON} ml-auto bg-transparent text-accent-text hover:bg-raised`}>
                    Queued · Cancel
                  </button>
                )}
              </div>
            </li>
          ))}
        </ListGroup>
      )}
    </>
  );
}

export function InboxView({ now, items, kept }: { now: number; items: InboxItemView[]; kept: InboxItemView[] }) {
  return (
    <div className="space-y-4.5 desk:space-y-5">
      <PageHeader title="To sort" back={{ href: "/track", label: "Track" }} subtitle={items.length === 0 ? undefined : `${items.length} waiting`} />
      <InboxItems now={now} items={items} />
      {kept.length > 0 && (
        <section aria-labelledby="kept" className="space-y-1.5">
          <SectionLabel id="kept">Kept for later</SectionLabel>
          <ListGroup label="Kept for later">
            {kept.map((item) => (
              <li key={item.id} className="border-t border-line px-3.5 py-3 first:border-t-0">
                <p className="line-clamp-2 break-words">{item.text}</p>
                <p className="text-small mt-0.5 text-ink-2">{item.sortedTo ? DESTINATION_LABELS[item.sortedTo] : ""}</p>
              </li>
            ))}
          </ListGroup>
          <p className="text-small px-1 text-ink-2">Trade notes join the journal and Brain items join Brain when those arrive.</p>
        </section>
      )}
    </div>
  );
}
