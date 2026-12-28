import { Layers, Tag } from "lucide-react";
import Link from "next/link";
import { TAG_LABELS } from "@/lib/collections";
import { collectionHref } from "@/lib/media";
import type { StandsIn } from "@/server/queries";

/** Where a title's page leads back to: the collection it was opened from, or its shelf. */
export const wayBack = ({ from }: Pick<StandsIn, "from">, shelf: string) => (from ? { href: collectionHref(from.id), label: from.name } : { href: shelf, label: "Media" });

/** Why it's in the collection he came from, and every theme and collection it's in. */
export function StandsInNote({ collections, from }: StandsIn) {
  if (collections.length === 0) return null;
  const about = from && [from.section, from.tag !== "essential" && TAG_LABELS[from.tag]].filter(Boolean).join(" · ");
  return (
    <div className="flex flex-col gap-3">
      {from?.note && (
        <div className="row rounded-row px-4 py-3">
          <h2 className="eyebrow text-ink-2!">Why watch this</h2>
          <p className="mt-1 wrap-anywhere">{from.note}</p>
          {about && <p className="text-small mt-1 text-ink-2">{about}</p>}
        </div>
      )}
      <ul aria-label="It’s in" className="flex flex-wrap gap-2">
        {collections.map(({ id, name, style }) => {
          const Icon = style === "collection" ? Layers : Tag;
          return <li key={id}><Link href={collectionHref(id)} className="row inline-flex min-h-11 items-center gap-2 rounded-field px-3.5 text-sm font-medium hover:border-accent"><Icon aria-hidden strokeWidth={1.8} className="size-4 text-ink-2" />{name}</Link></li>;
        })}
      </ul>
    </div>
  );
}
