"use client";

import Link from "next/link";
import { Badge } from "@/components/Badge";
import { Section } from "@/components/Section";
import { bySection, isOut, outText } from "@/lib/collections";
import { MEDIA_WORDS, placedHref, timeText, type MediaStatus } from "@/lib/media";
import type { PlacedTitle } from "@/server/services/collections";
import { Cover } from "../../parts";

type Props = { collectionId: number; items: PlacedTitle[]; today: string; onMove: (item: PlacedTitle, status: MediaStatus) => void };

/** Every title as a big poster under its section's heading. What he has seen stays where it is, with its tick filled in. */
export function Posters({ collectionId, items, today, onMove }: Props) {
  return bySection(items).map(({ section, items: own }, i) => (
    <Section key={`${section}-${i}`} label={section || "Titles"} aside={<span className="mono">{own.filter(({ status }) => status === "done").length}/{own.length}</span>}>
      <ul aria-label={section || "Titles"} className="mt-1 grid grid-cols-3 gap-x-3 gap-y-5 desk:grid-cols-6 desk:gap-x-5 desk:gap-y-7">
        {own.map((item) => <Poster key={item.id} collectionId={collectionId} item={item} today={today} onMove={onMove} />)}
      </ul>
    </Section>
  ));
}

function Poster({ collectionId, item, today, onMove }: Omit<Props, "items"> & { item: PlacedTitle }) {
  const seen = item.status === "done";
  const out = isOut(item, today);
  const words = MEDIA_WORDS[item.kind].status;
  return (
    <li className="relative min-w-0">
      <Link href={placedHref(item, collectionId)} className="flex min-w-0 flex-col gap-2 rounded-field">
        <Cover kind={item.kind} cover={item.cover} className="w-full" />
        <span className="line-clamp-2 text-sm font-medium wrap-anywhere">{item.title}</span>
        {(!out || item.minutes !== null || item.status === "in_progress") && <span className="mono text-small -mt-1.5 text-ink-2">{item.status === "in_progress" ? words.in_progress : out ? timeText(item.minutes!) : outText(item, today)}</span>}
        {item.tag === "extra" && <Badge className="self-start">Extra</Badge>}
        {item.note && <span className="text-small line-clamp-3 text-ink-2 max-desk:hidden">{item.note}</span>}
      </Link>
      {/* Over the poster's corner, but not in its link: a tick is its own button. */}
      {(out || seen) && (
        <span className="pointer-events-none absolute inset-x-0 top-0 flex aspect-2/3 items-end justify-end">
          <button type="button" aria-pressed={seen} aria-label={`${item.title}: ${words.done.toLowerCase()}`} onClick={() => onMove(item, seen ? "backlog" : "done")} className="pointer-events-auto grid size-11 place-items-center rounded-field">
            <span className={`solid grid size-8 place-items-center rounded-full border-[1.5px] shadow-menu transition-colors duration-base ${seen ? "border-ok bg-ok text-on-ok" : "border-ink-3 bg-surface text-ink-2"}`}>
              <svg viewBox="0 0 24 24" aria-hidden className="size-4.5" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round"><path d="M4 12.5l5 5L20 6.5" /></svg>
            </span>
          </button>
        </span>
      )}
    </li>
  );
}
