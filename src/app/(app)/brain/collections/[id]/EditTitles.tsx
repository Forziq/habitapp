"use client";

import { X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/Button";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { SortableGroup } from "@/components/SortableGroup";
import { draggedTo, TAG_LABELS, type CollectionStyle } from "@/lib/collections";
import { MEDIA_KIND_NAMES } from "@/lib/media";
import type { PlacedTitle } from "@/server/services/collections";
import { Cover } from "../../parts";
import { PlaceSheet } from "./PlaceSheet";

type Props = { collectionId: number; style: CollectionStyle; items: PlacedTitle[]; onMoveTo: (id: number, to: number) => void; onTakeOut: (item: PlacedTitle) => void; onAdd: () => void };

/** Edit mode: a row a title. A collection's drag to another place and open to change what's said about them; a theme's can only be taken out. */
export function EditTitles({ collectionId, style, items, onMoveTo, onTakeOut, onAdd }: Props) {
  const [open, setOpen] = useState<number | null>(null);
  const opened = items.find(({ id }) => id === open);
  const picture = (item: PlacedTitle) => <Cover still kind={item.kind} cover={item.cover} className="w-8 rounded-tag!" />;

  function reorder(ids: number[]) {
    const moved = draggedTo(items.map(({ id }) => id), ids);
    if (moved) onMoveTo(moved.id, moved.to);
  }

  return (
    <div className="flex flex-col gap-4 desk:max-w-184">
      <Button variant="quiet" onClick={onAdd} className="self-start">Add titles</Button>
      {items.length > 0 && (style === "theme" ? (
        <ListGroup label="Titles">
          {items.map((item) => <ListRow key={item.id} leading={picture(item)} title={item.title} subtitle={[MEDIA_KIND_NAMES[item.kind], item.year].filter(Boolean).join(" · ")} trailing={<IconButton variant="plain" label={`Take out ${item.title}`} onClick={() => onTakeOut(item)} icon={<X aria-hidden strokeWidth={1.8} className="size-5" />} />} />)}
        </ListGroup>
      ) : (
        <SortableGroup
          items={items}
          label="Titles"
          reordering={false}
          nameOf={({ title }) => title}
          onReorder={reorder}
          renderRow={(item, _, handle) => (
            <ListRow as="div" leading={<span className="flex items-center gap-3">{handle}{picture(item)}</span>} title={item.title} subtitle={[item.section, item.tag !== "essential" && TAG_LABELS[item.tag], item.note && "Has a note"].filter(Boolean).join(" · ") || undefined} onClick={() => setOpen(item.id)} disclosure />
          )}
        />
      ))}
      {opened && <PlaceSheet key={opened.id} collectionId={collectionId} item={opened} items={items} onMoveTo={onMoveTo} onTakeOut={onTakeOut} onClose={() => setOpen(null)} />}
    </div>
  );
}
