import { BookOpen, Star } from "lucide-react";
import { RATINGS } from "@/lib/media";
import type { ImageLinks } from "@/server/media-links";

export const bookHref = (bookId: number) => `/brain/books/${bookId}`;

/** A 2:3 cover, or its place with a book on it. The title is always beside it, so it says nothing itself. */
export function Cover({ cover, large = false, className = "" }: { cover: ImageLinks | null; large?: boolean; className?: string }) {
  const box = `block aspect-2/3 shrink-0 overflow-hidden rounded-field ${className}`;
  if (!cover) {
    return (
      <span aria-hidden className={`${box} grid! place-items-center bg-linear-to-br from-(--blob-lilac) to-(--blob-teal) text-ink-2 inset-ring inset-ring-line`}>
        <BookOpen strokeWidth={1.8} className="size-6" />
      </span>
    );
  }
  return (
    <span className={box}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a signed link to the app's own storage */}
      <img src={large ? cover.full : cover.thumb} alt="" loading="lazy" className="size-full object-cover" />
    </span>
  );
}

export function Rating({ value }: { value: number }) {
  return (
    <span className="mono text-small inline-flex min-h-6 items-center gap-1 text-ink-2">
      <Star aria-hidden fill="currentColor" strokeWidth={1.8} className="size-3.5" />
      <span aria-hidden>{value}/5</span>
      <span className="sr-only">{value} of 5 stars</span>
    </span>
  );
}

/** Five stars to press. The one that is chosen takes itself back. */
export function RatingField({ value, onChange }: { value: number | null; onChange: (rating: number | null) => void }) {
  return (
    <fieldset>
      <legend className="text-field-label mb-1.5">Rating</legend>
      <div className="-ml-2.5 flex">
        {RATINGS.map((rating) => (
          <button key={rating} type="button" aria-pressed={value === rating} aria-label={`${rating} of 5`} onClick={() => onChange(value === rating ? null : rating)} className="grid size-11 place-items-center rounded-button text-ink hover:bg-row">
            <Star aria-hidden strokeWidth={1.8} fill={value !== null && rating <= value ? "currentColor" : "none"} className="size-6" />
          </button>
        ))}
      </div>
    </fieldset>
  );
}
