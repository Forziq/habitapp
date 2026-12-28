import { Star } from "lucide-react";
import type { ReactNode } from "react";
import { MEDIA_ICONS } from "@/components/media-icons";
import { relativeDay } from "@/lib/dates";
import { pressStar, RATINGS, starFill, type MediaKind } from "@/lib/media";
import type { ImageLinks } from "@/server/media-links";
import { SharpCover } from "./SharpCover";

/** "Started today", "Started Tue 8 Dec". */
export function startedText(date: string, today: string): string {
  const day = relativeDay(date, today);
  return `Started ${/\d/.test(day) ? day : day.toLowerCase()}`;
}

/**
 * A 2:3 cover, or its place with the kind's icon. The title is always beside it, so it says nothing itself.
 * `data-poster` is what glides to a title's page and back (page-motion.ts): "big" is where it lands.
 */
export function Cover({ kind, cover, large = false, still = false, className = "" }: { kind: MediaKind; cover: ImageLinks | null; large?: boolean; /** Never glides. */ still?: boolean; className?: string }) {
  const poster = still ? undefined : large ? "big" : "small";
  const box = `block aspect-2/3 shrink-0 overflow-hidden rounded-field ${className}`;
  if (!cover) {
    const Icon = MEDIA_ICONS[kind];
    return (
      <span aria-hidden data-poster={poster} className={`${box} grid! place-items-center bg-linear-to-br from-(--blob-lilac) to-(--blob-teal) text-ink-2 inset-ring inset-ring-line`}>
        <Icon strokeWidth={1.8} className="size-6" />
      </span>
    );
  }
  return (
    <span data-poster={poster} className={box}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a signed link to the app's own storage */}
      {large ? <SharpCover cover={cover} /> : <img src={cover.thumb} alt="" loading="lazy" className="size-full object-cover" />}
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

const STAR = "M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5L2.6 9.4l6.5-.9z";

/** Five stars to press: a press gives the whole star, a second one half of it, a third none. */
export function RatingField({ value, onChange, legend = "Rating", hideLegend = false, children }: { value: number | null; onChange: (rating: number | null) => void; legend?: string; hideLegend?: boolean; /** Beside the stars. */ children?: ReactNode }) {
  return (
    <fieldset>
      <legend className={hideLegend ? "sr-only" : "text-field-label mb-1.5"}>{legend}</legend>
      <div className="-ml-2.5 flex items-center">
        {RATINGS.map((star) => {
          const fill = starFill(value, star);
          const label = fill === 0.5 ? `${star - 0.5} of 5, press to clear` : value === star ? `${star} of 5, press again for a half` : `${star} of 5`;
          return (
            <button key={star} type="button" aria-pressed={value !== null && Math.ceil(value) === star} aria-label={label} onClick={() => onChange(pressStar(value, star))} className="grid size-11 place-items-center rounded-button text-ink hover:bg-row">
              <svg aria-hidden viewBox="0 0 24 24" className="size-6.5">
                {fill > 0 && <path d={STAR} fill="currentColor" style={fill < 1 ? { clipPath: "inset(0 50% 0 0)" } : undefined} />}
                <path d={STAR} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round" />
              </svg>
            </button>
          );
        })}
        {children}
      </div>
    </fieldset>
  );
}
