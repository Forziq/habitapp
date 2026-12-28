"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Field, FieldError } from "@/components/Field";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { genreFor, GENRES, LINE_MAX, looksLike, NAME_MAX, type CollectionStyle, type Genre } from "@/lib/collections";
import { collectionHref } from "@/lib/media";
import { createCollection } from "@/server/actions/collections";
import { PickTitles, type Pickable } from "./PickTitles";

const FORM_ID = "collection-form";

/** Makes a theme or a collection. A theme's name suggests the genre it fills itself with, a collection's the titles he has already. */
export function NewCollection({ open, style, items, onClose }: { open: boolean; style: CollectionStyle; items: Pickable[]; onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [line, setLine] = useState("");
  /** undefined: he left it to the name. */
  const [chosen, setChosen] = useState<Genre | null>();
  const [picked, setPicked] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const theme = style === "theme";
  const genre = chosen === undefined ? genreFor(name) : chosen;
  const offered = theme ? [] : looksLike(name, items);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(undefined);
    // One he ticked and then lost by typing on isn't added behind his back.
    const mediaIds = picked.filter((id) => offered.some((item) => item.id === id));
    const result = await createCollection({ name, line, style, genre: theme ? genre : null, mediaIds }).catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Try again." }));
    setSaving(false);
    if (!result.ok) return setError(result.error);
    pressField();
    onClose();
    router.push(collectionHref(result.data));
  }

  return (
    <Sheet open={open} onClose={onClose} title={theme ? "New theme" : "New collection"} primaryAction={{ label: saving ? "Saving…" : theme ? "Make the theme" : "Make the collection", form: FORM_ID, working: saving }}>
      <form id={FORM_ID} onSubmit={submit} className="flex flex-col gap-4">
        <Field id="collection-name" data-autofocus label="Name" strong required maxLength={NAME_MAX} autoComplete="off" placeholder={theme ? "Horror, Anime, Comfort…" : "Marvel, Fast & Furious…"} value={name} onChange={(e) => setName(e.target.value)} />
        <Field id="collection-line" label="A line about it" maxLength={LINE_MAX} autoComplete="off" placeholder="Optional" value={line} onChange={(e) => setLine(e.target.value)} />
        {theme && <GenreField genre={genre} onChange={setChosen} />}
        {offered.length > 0 && <PickTitles label="You have these already" items={offered} picked={picked} onChange={setPicked} />}
        {error && <FieldError>{error}</FieldError>}
      </form>
    </Sheet>
  );
}

/** What a theme fills itself with. */
export function GenreField({ genre, onChange }: { genre: Genre | null; onChange: (genre: Genre | null) => void }) {
  return (
    <Field as="select" id="theme-genre" label="Fills itself with" value={genre ?? ""} onChange={(e) => onChange(GENRES.find((one) => one === e.target.value) ?? null)}>
      <option value="">Nothing, I add them</option>
      {GENRES.map((one) => <option key={one} value={one}>{one}</option>)}
    </Field>
  );
}
