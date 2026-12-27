import { Star } from "lucide-react";
import type { ReactNode } from "react";
import { noteLook, type NoteRef } from "@/lib/perfume-notes";
import { NotePicture } from "./Bottle";

/** "4.5" with a star before it. */
export function Stars({ value }: { value: number }) {
  return (
    <span className="mono inline-flex min-h-6 items-center gap-1 text-sm">
      <Star aria-hidden fill="currentColor" strokeWidth={0} className="size-3.5" />
      <span aria-hidden>{value}</span>
      <span className="sr-only">{value} of 5 stars</span>
    </span>
  );
}

/** A note's picture on a tile of its colour. */
export function NoteTile({ note, className = "size-11 rounded-field", picture }: { note: NoteRef; className?: string; picture?: string }) {
  return (
    <span aria-hidden style={{ "--note": noteLook(note).colour } as React.CSSProperties} className={`note-tile grid shrink-0 place-items-center ${className}`}>
      <NotePicture note={note} className={picture} />
    </span>
  );
}

/** A note and what his stars say about it. */
export function NoteScoreRow({ note, count, average }: { note: NoteRef; count: number; average: number }) {
  return (
    <li className="flex items-center gap-3">
      <NoteTile note={note} />
      <span className="min-w-0 flex-1">
        <span className="block font-medium wrap-anywhere">{note.name}</span>
        <span className="text-small text-ink-2">in <span className="mono">{count}</span> you rated</span>
      </span>
      <span className="mono text-xl">{average.toFixed(1)}</span>
    </li>
  );
}

/** One of the cards under a perfume, or in the cabinet. */
export function ScentCard({ title, label = title, note, className = "", children }: { title: string; label?: string; note?: string; className?: string; children: ReactNode }) {
  return (
    <section aria-label={label} className={`glass glass-strong flex min-w-0 flex-col gap-3.5 rounded-panel p-5 desk:p-6 ${className}`}>
      <div>
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        {note && <p className="text-small mt-0.5 text-ink-2">{note}</p>}
      </div>
      {children}
    </section>
  );
}
