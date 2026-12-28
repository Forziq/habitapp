"use client";

import { ListGroup, ListRow } from "@/components/ListGroup";
import { PickMark } from "@/components/Tick";
import { MEDIA_KIND_NAMES, type MediaKind } from "@/lib/media";

export type Pickable = { id: number; kind: MediaKind; title: string; creator: string; year: number | null };

/** Titles to tick, for a collection or a theme. */
export function PickTitles({ label, items, picked, onChange }: { label: string; items: Pickable[]; picked: number[]; onChange: (picked: number[]) => void }) {
  return (
    <div>
      <p className="text-field-label mb-1.5">{label}</p>
      <ListGroup label={label}>
        {items.map(({ id, kind, title, creator, year }) => {
          const on = picked.includes(id);
          return (
            <ListRow
              key={id}
              title={<>{title}<span className="sr-only">{on ? ", picked" : ""}</span></>}
              subtitle={[MEDIA_KIND_NAMES[kind], creator, year].filter(Boolean).join(" · ")}
              onClick={() => onChange(on ? picked.filter((one) => one !== id) : [...picked, id])}
              after={<PickMark picked={on} />}
            />
          );
        })}
      </ListGroup>
    </div>
  );
}
