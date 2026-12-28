import Link from "next/link";
import { Meter } from "@/components/Meter";
import { cardFronts, routeProgress, type Route } from "@/lib/collections";
import { collectionHref } from "@/lib/media";
import type { PlacedTitle } from "@/server/services/collections";
import { Cover } from "./parts";

/** How far each poster behind the front one is moved up and to the right, in per cent of the card. */
const STEP = 8;

/** A collection on a shelf: a small stack with the next one to watch in front, so it never passes for one film. */
export function CollectionCard({ id, name, route, items, today }: { id: number; name: string; route: Route; items: PlacedTitle[]; today: string }) {
  const fronts = cardFronts(items, route, today);
  const { done, total } = routeProgress(items, route);
  const count = `${done} of ${total}`;
  return (
    <li>
      <Link href={collectionHref(id)} className="flex min-w-0 flex-col gap-2 rounded-field">
        <span aria-hidden className="relative block aspect-2/3 w-full">
          {(fronts.length > 0 ? fronts : [null]).map((item, i) => (
            <span key={item?.id ?? 0} className="absolute block" style={{ left: `${i * STEP}%`, bottom: `${i * STEP}%`, width: `${100 - 2 * STEP}%`, zIndex: -i }}>
              <Cover still={i > 0} kind={item?.kind ?? "film"} cover={item?.cover ?? null} className={`w-full shadow-lift ${i > 0 ? "brightness-75 saturate-75" : ""}`} />
            </span>
          ))}
        </span>
        <span className="line-clamp-2 text-sm font-medium wrap-anywhere">{name}</span>
        <span className="mono text-small -mt-1.5 text-ink-2">{total > 0 ? count : "Empty"}</span>
        {total > 0 && <Meter part={done / total} label={count} className="-mt-0.5 h-1!" />}
      </Link>
    </li>
  );
}
