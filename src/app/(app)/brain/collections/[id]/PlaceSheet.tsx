"use client";

import { useState, type FormEvent } from "react";
import { Field, FieldError } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { COLLECTION_TAGS, NOTE_MAX, SECTION_MAX, TAG_LABELS, type CollectionTag } from "@/lib/collections";
import { updatePlace } from "@/server/actions/collections";
import type { PlacedTitle } from "@/server/services/collections";

const FORM_ID = "place-form";
const WHAT_TAGS_DO: Record<CollectionTag, string> = { essential: "On both routes.", optional: "Only on the full route.", extra: "Beside the route, never counted." };

type Props = { collectionId: number; item: PlacedTitle; items: PlacedTitle[]; onMoveTo: (id: number, to: number) => void; onTakeOut: (item: PlacedTitle) => void; onClose: () => void };

/** What a collection says about one title, and where it stands: "Move to" saves dragging it past forty others. */
export function PlaceSheet({ collectionId, item, items, onMoveTo, onTakeOut, onClose }: Props) {
  const at = items.findIndex(({ id }) => id === item.id) + 1;
  const [note, setNote] = useState(item.note);
  const [section, setSection] = useState(item.section);
  const [tag, setTag] = useState(item.tag);
  const [place, setPlace] = useState(String(at));
  const [error, setError] = useState<string>();
  const sections = [...new Set(items.map((one) => one.section).filter(Boolean))];

  async function submit(event: FormEvent) {
    event.preventDefault();
    const changes = { ...(note !== item.note && { note }), ...(tag !== item.tag && { tag }), ...(section !== item.section && { section }) };
    if (Object.keys(changes).length > 0) {
      const result = await updatePlace(collectionId, item.id, changes).catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Try again." }));
      if (!result.ok) return setError(result.error);
    }
    if (Number(place) !== at) onMoveTo(item.id, Number(place) - 1);
    onClose();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={item.title}
      primaryAction={{ label: "Save", form: FORM_ID }}
      secondaryAction={{ label: "Take it out", onClick: () => { onTakeOut(item); onClose(); } }}
    >
      <form id={FORM_ID} onSubmit={submit} className="flex flex-col gap-4">
        <Field as="textarea" id="place-note" label="Why watch this" rows={3} maxLength={NOTE_MAX} placeholder="Optional" value={note} onChange={(e) => setNote(e.target.value)} />
        <div>
          <SegmentedControl name="place-tag" legend="How it counts" options={COLLECTION_TAGS.map((value) => ({ value, label: TAG_LABELS[value] }))} value={tag} onChange={setTag} />
          <p className="text-small mt-1.5 text-ink-2">{WHAT_TAGS_DO[tag]}</p>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
          <Field id="place-section" label="Section" list="place-sections" maxLength={SECTION_MAX} autoComplete="off" placeholder="Phase One" value={section} onChange={(e) => setSection(e.target.value)} />
          <Field id="place-at" label="Move to" figure type="number" inputMode="numeric" required min={1} max={items.length} value={place} onChange={(e) => setPlace(e.target.value)} />
          <datalist id="place-sections">{sections.map((one) => <option key={one} value={one} />)}</datalist>
        </div>
        {error && <FieldError>{error}</FieldError>}
      </form>
    </Sheet>
  );
}
