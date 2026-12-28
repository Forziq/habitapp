"use client";

import { useState, type FormEvent } from "react";
import { Field, FieldError } from "@/components/Field";
import { Sheet } from "@/components/Sheet";
import { LINE_MAX, NAME_MAX } from "@/lib/collections";
import { updateCollection } from "@/server/actions/collections";
import type { CollectionView } from "@/server/services/collections";
import { GenreField } from "../../NewCollection";

const FORM_ID = "details-form";

/** Its name, the line about it, and what a theme fills itself with. */
export function DetailsSheet({ open, collection, onClose }: { open: boolean; collection: CollectionView; onClose: () => void }) {
  const [name, setName] = useState(collection.name);
  const [line, setLine] = useState(collection.line);
  const [genre, setGenre] = useState(collection.genre);
  const [error, setError] = useState<string>();

  async function submit(event: FormEvent) {
    event.preventDefault();
    const result = await updateCollection(collection.id, { name, line, ...(collection.style === "theme" && { genre }) }).catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Try again." }));
    if (!result.ok) return setError(result.error);
    onClose();
  }

  return (
    <Sheet open={open} onClose={onClose} title={`Edit the ${collection.style}`} primaryAction={{ label: "Save", form: FORM_ID }}>
      <form id={FORM_ID} onSubmit={submit} className="flex flex-col gap-4">
        <Field id="details-name" label="Name" strong required maxLength={NAME_MAX} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
        <Field id="details-line" label="A line about it" maxLength={LINE_MAX} autoComplete="off" placeholder="Optional" value={line} onChange={(e) => setLine(e.target.value)} />
        {collection.style === "theme" && <GenreField genre={genre} onChange={setGenre} />}
        {error && <FieldError>{error}</FieldError>}
      </form>
    </Sheet>
  );
}
