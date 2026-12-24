"use client";

import { ChartCandlestick, Inbox, ListChecks, Sparkles, SquareCheck, Trash2, UserRound, Waypoints, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { RunButton } from "@/components/Ai";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { CaptureButton } from "@/components/Capture";
import { EmptyState } from "@/components/EmptyState";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { PickMark } from "@/components/Tick";
import { useToast } from "@/components/Toast";
import { useIsDesktop } from "@/components/useIsDesktop";
import type { InboxDestination } from "@/lib/capture";
import { shortDate, instantParts, timeAgo } from "@/lib/dates";
import { cancelInboxSort, queueInboxSort } from "@/server/actions/capture";
import type { InboxItemView } from "@/server/services/inbox";
import { useSorting } from "./useSorting";

/** Where a note can go, in the order of the keys 1 to 5. */
export const PLACES: { to: InboxDestination; short: string; label: string; Icon: LucideIcon }[] = [
  { to: "task", short: "Task", label: "To task", Icon: ListChecks },
  { to: "trade_note", short: "Trade", label: "Trade note", Icon: ChartCandlestick },
  { to: "brain", short: "Brain", label: "Brain", Icon: Waypoints },
  { to: "person", short: "Person", label: "Person", Icon: UserRound },
  { to: "deleted", short: "Delete", label: "Delete", Icon: Trash2 },
];

const NONE: ReadonlySet<number> = new Set();

/** The photo of a note, small, opening in full. */
export function NotePhoto({ item, className = "h-13.5 w-18" }: { item: InboxItemView; className?: string }) {
  if (!item.photo) return null;
  return (
    <a href={item.photo.full} target="_blank" rel="noreferrer" className="block shrink-0">
      {/* Signed links change every few minutes, so next/image can't cache them. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={item.photo.thumb} alt="Photo, open full size" loading="lazy" className={`rounded-field border border-line object-cover ${className}`} />
    </a>
  );
}

/** To sort: captured notes, each with its places. A few can be picked and queued for Claude. */
export function InboxView({ now, items, kept }: { now: number; items: InboxItemView[]; kept: InboxItemView[] }) {
  const toast = useToast();
  const desktop = useIsDesktop();
  const { shown, sort, picker } = useSorting(items);
  const [picking, setPicking] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<number>>(NONE);
  const [busy, setBusy] = useState(false);

  const queued = shown.filter((item) => item.queued);
  const waiting = shown.filter((item) => !item.queued);
  // On desktop the note that has waited longest is the one big thing.
  const oldest = desktop ? waiting.at(-1) : undefined;
  const list = waiting.filter((item) => item !== oldest);
  const choosing = picking || desktop;
  const picked = (picking && !desktop ? waiting : list).filter((item) => selected.has(item.id));

  // Keys 1 to 5 send the big note off.
  const onKey = useRef<(event: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    onKey.current = (event) => {
      const place = PLACES[Number(event.key) - 1];
      if (!oldest || !place || event.metaKey || event.ctrlKey || event.altKey) return;
      if ((event.target as HTMLElement).closest("input, textarea, select") || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      sort(oldest, place.to);
    };
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey.current(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  function toggle(id: number) {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    setSelected(next);
  }

  function stopPicking() {
    setPicking(false);
    setSelected(NONE);
  }

  async function queue() {
    if (picked.length === 0 || busy) return;
    setBusy(true);
    const result = await queueInboxSort(picked.map((item) => item.id));
    setBusy(false);
    if (!result.ok) return toast(result.error, { tone: "error" });
    stopPicking();
    toast(picked.length === 1 ? "Queued for Claude" : `${picked.length} queued for Claude`);
  }

  async function cancel(item: InboxItemView) {
    const result = await cancelInboxSort(item.id);
    if (!result.ok) toast(result.error, { tone: "error" });
  }

  const queueButton = (
    <Button variant={desktop ? "quiet" : "primary"} size={desktop ? "small" : "large"} onClick={queue} disabled={busy || picked.length === 0} className={desktop ? "" : "w-full"}>
      <Sparkles aria-hidden strokeWidth={1.8} className="size-4.5" />
      {picked.length === 0 ? "Queue for Claude" : `Queue ${picked.length} for Claude`}
    </Button>
  );

  const notes = (
    <ListGroup label="To sort">
      {(oldest ? list : waiting).map((item) => (
        <li key={item.id} className="border-t border-line first:border-t-0">
          {choosing ? (
            <div className="flex items-center gap-3 pr-4">
              <label className={`flex min-h-16 min-w-0 flex-1 cursor-pointer items-center gap-3 py-3 pl-4 has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-accent ${selected.has(item.id) ? "bg-accent-soft" : ""}`}>
                <input type="checkbox" checked={selected.has(item.id)} onChange={() => toggle(item.id)} className="sr-only" />
                <PickMark picked={selected.has(item.id)} />
                <NoteText item={item} now={now} />
              </label>
              <NotePhoto item={item} />
            </div>
          ) : (
            <div className="px-4 py-3.5">
              <div className="flex items-start justify-between gap-3">
                <NoteText item={item} now={now} />
                <NotePhoto item={item} />
              </div>
              <div className="mt-3 grid grid-cols-5 gap-1.5">
                {PLACES.map(({ to, short, label, Icon }) => (
                  <button key={to} type="button" aria-label={label} onClick={() => sort(item, to)} className="row pressable flex min-h-14 flex-col items-center justify-center gap-1 rounded-field text-xs font-medium">
                    <Icon aria-hidden strokeWidth={1.8} className="size-4.5" />
                    {short}
                  </button>
                ))}
              </div>
            </div>
          )}
        </li>
      ))}
    </ListGroup>
  );

  return (
    <div className="flex flex-col gap-6" style={picking && !desktop ? ({ "--dock": "84px" } as CSSProperties) : undefined}>
      <PageHeader
        title={picking && !desktop ? `${picked.length} picked` : "To sort"}
        back={{ href: "/track", label: "Track" }}
        subtitle={waiting.length === 0 || (picking && !desktop) ? undefined : `${waiting.length} waiting`}
        actions={
          waiting.length > 0 &&
          (picking ? (
            <Button variant="quiet" size="small" onClick={stopPicking}>Done</Button>
          ) : (
            <Button variant="quiet" size="small" onClick={() => setPicking(true)}>
              <SquareCheck aria-hidden strokeWidth={1.8} className="size-4.5" />
              Pick
            </Button>
          ))
        }
        desktopActions={<CaptureButton />}
      />

      {shown.length === 0 && kept.length === 0 ? (
        <EmptyState icon={Inbox} title="Nothing to sort"><CaptureButton label="Capture something" variant="quiet" size="large" /></EmptyState>
      ) : (
        <div className="flex flex-col gap-6 desk:grid desk:grid-cols-[1.4fr_1fr] desk:items-start">
          <div className="min-w-0 empty:hidden max-desk:contents">
            {oldest ? <OldestNote key={oldest.id} item={oldest} now={now} onSort={(to) => sort(oldest, to)} /> : waiting.length > 0 ? !desktop && notes : <EmptyState icon={Inbox} title="Nothing to sort" />}
          </div>
          <div className="flex min-w-0 flex-col gap-6">
            {desktop && list.length > 0 && <Section label="Up next" aside={queueButton}>{notes}</Section>}
            {queued.length > 0 && (
              <Section label="Queued" aside={<span className="mono">{queued.length}</span>}>
                <ListGroup label="Queued">
                  {queued.map((item) => (
                    <ListRow
                      key={item.id}
                      leading={<IconTile Icon={Sparkles} accent />}
                      title={<span className="line-clamp-3 whitespace-pre-line">{item.text || "Photo"}</span>}
                      subtitle={<span className="mt-1 block"><Badge tone="queued">Queued for Claude</Badge><RunButton job={{ type: "sort_inbox", targetId: item.id }} className="mt-2 flex!" /></span>}
                      trailing={<Button variant="ghost" size="small" onClick={() => cancel(item)}>Cancel</Button>}
                    />
                  ))}
                </ListGroup>
              </Section>
            )}
            {kept.length > 0 && (
              <Section label="Kept for later" aside={<span className="mono">{kept.length}</span>}>
                <ListGroup label="Kept for later">
                  {kept.map((item) => (
                    <ListRow
                      key={item.id}
                      leading={<IconTile Icon={item.sortedTo === "trade_note" ? ChartCandlestick : Waypoints} />}
                      title={<span className="line-clamp-3 whitespace-pre-line">{item.text || "Photo"}</span>}
                      subtitle={`${item.sortedTo === "trade_note" ? "Trade note" : "For Brain"} · ${shortDate(instantParts(item.createdAt).date)}`}
                      trailing={<NotePhoto item={item} />}
                    />
                  ))}
                </ListGroup>
              </Section>
            )}
          </div>
        </div>
      )}

      {picker}
      {picking && !desktop && (
        <div data-dock className="glass glass-dock fixed inset-x-3 bottom-[calc(100px+max(0px,env(safe-area-inset-bottom)-20px))] z-30 rounded-[18px] p-2">{queueButton}</div>
      )}
    </div>
  );
}

function NoteText({ item, now }: { item: InboxItemView; now: number }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="line-clamp-4 whitespace-pre-line font-medium wrap-anywhere">{item.text || "Photo"}</span>
      <span className="text-small mt-0.5 block text-ink-2">{timeAgo(item.createdAt, now)}</span>
    </span>
  );
}

function IconTile({ Icon, accent }: { Icon: LucideIcon; accent?: boolean }) {
  return <span className={`grid size-10 place-items-center rounded-field bg-row ${accent ? "text-accent" : "text-ink-2"}`}><Icon aria-hidden strokeWidth={1.8} className="size-5" /></span>;
}

/** Desktop: the note that has waited longest, with its places on the keys 1 to 5. */
function OldestNote({ item, now, onSort }: { item: InboxItemView; now: number; onSort: (to: InboxDestination) => void }) {
  return (
    <section aria-label="Oldest note" className="glass glass-strong flex min-h-105 flex-col justify-between gap-6 rounded-hero p-8">
      <div className="flex items-center justify-between gap-3">
        <h2 className="eyebrow">Oldest first</h2>
        <span className="text-small text-ink-2">{timeAgo(item.createdAt, now)}</span>
      </div>
      <div className="flex flex-col gap-4">
        <p className="line-clamp-6 whitespace-pre-line text-[2rem] font-semibold leading-10 tracking-[-0.02em] wrap-anywhere">{item.text || "Photo"}</p>
        <NotePhoto item={item} className="h-40" />
      </div>
      <div className="grid grid-cols-3 gap-3">
        {PLACES.map(({ to, label, Icon }, index) => (
          <button key={to} type="button" onClick={() => onSort(to)} className="row pressable flex min-h-20 flex-col justify-between rounded-row p-3.5 text-left text-control font-medium">
            <span className="flex items-start justify-between">
              <Icon aria-hidden strokeWidth={1.8} className="size-5" />
              <kbd aria-hidden className="small-mono text-ink-3">{index + 1}</kbd>
            </span>
            {label}
          </button>
        ))}
      </div>
    </section>
  );
}
