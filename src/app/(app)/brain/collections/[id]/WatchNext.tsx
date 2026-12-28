"use client";

import { Dices } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { IconButton } from "@/components/IconButton";
import { MEDIA_KIND_NAMES, MEDIA_WORDS, placedHref, timeText, type MediaStatus } from "@/lib/media";
import type { PlacedTitle } from "@/server/services/collections";
import { Cover } from "../../parts";

type Props = {
  label: string;
  collectionId: number;
  item: PlacedTitle;
  /** Extras worth seeing first. */
  before?: PlacedTitle[];
  onMove: (item: PlacedTitle, status: MediaStatus) => void;
  onAnother?: () => void;
};

/** The one to watch now, and its one button. A film is watched in one tap; what takes longer is started first. */
export function WatchNext({ label, collectionId, item, before = [], onMove, onAnother }: Props) {
  const words = MEDIA_WORDS[item.kind];
  const active = item.status === "in_progress";
  const oneTap = active || item.kind === "film";
  const href = placedHref(item, collectionId);
  return (
    <Card as="section" hero aria-label={label} className="flex flex-col gap-5 p-5 desk:p-7">
      <div className="flex gap-5 desk:gap-7">
        <Link href={href} tabIndex={-1} aria-hidden className="shrink-0"><Cover large kind={item.kind} cover={item.cover} className="w-28 desk:w-44" /></Link>
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="eyebrow">{label}</h2>
          <Link href={href} className="mt-1 flex min-h-11 flex-col justify-center rounded-field">
            <span className="text-title line-clamp-3 wrap-anywhere">{item.title}</span>
            <span className="mt-0.5 text-sm text-ink-2">{[MEDIA_KIND_NAMES[item.kind], item.minutes && timeText(item.minutes), item.year].filter(Boolean).join(" · ")}</span>
          </Link>
          {item.note && <p className="mt-2 line-clamp-4 wrap-anywhere max-desk:text-sm">{item.note}</p>}
        </div>
      </div>
      {before.length > 0 && (
        <div className="-my-2 flex flex-wrap items-center gap-x-1.5 text-sm">
          <span className="text-ink-2">Good to see first:</span>
          {before.map((one) => <Link key={one.id} href={placedHref(one, collectionId)} className="inline-flex min-h-11 items-center rounded-lg font-medium underline decoration-ink-3 underline-offset-4 hover:decoration-accent">{one.title}</Link>)}
        </div>
      )}
      <div className="flex gap-2">
        <Button className="flex-1" onClick={() => onMove(item, oneTap ? "done" : "in_progress")}>{oneTap ? words.status.done : words.start}</Button>
        {onAnother && <IconButton label="Another one" onClick={onAnother} className="size-12!" icon={<Dices aria-hidden strokeWidth={1.8} className="size-5" />} />}
      </div>
    </Card>
  );
}
