"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Field, FieldError, fieldClass } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { MEDIA_KIND_NAMES, MEDIA_KINDS, MEDIA_STATUSES, MEDIA_WORDS, mediaHref, type MediaKind, type MediaStatus } from "@/lib/media";
import { addTitles } from "@/server/actions/collections";
import { addMedia, findMedia, updateMedia } from "@/server/actions/media";
import type { FoundMedia } from "@/server/media-lookup";
import type { MediaView } from "@/server/services/media-items";

const FORM_ID = "media-form";
const TYPING_PAUSE_MS = 500;
const MIN_QUERY = 3;
const KIND_OPTIONS = MEDIA_KINDS.map((value) => ({ value, label: MEDIA_KIND_NAMES[value] }));

type Props = { open: boolean; onClose: () => void; /** The theme or collection a new one goes straight into, instead of opening its page. */ into?: number } & ({ item: MediaView; kind?: never } | { item?: never; /** What it starts on. */ kind: MediaKind });

/** Finds a film, show, book or game by its name and fills in the rest, or takes it typed. Also changes one that's there. */
export function MediaSheet({ open, item, kind: first, into, onClose }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [kind, setKind] = useState<MediaKind>(item?.kind ?? first ?? "film");
  const [title, setTitle] = useState(item?.title ?? "");
  const [creator, setCreator] = useState(item?.creator ?? "");
  const before = String((item?.kind === "book" ? item.pages : item?.minutes) ?? "");
  const [length, setLength] = useState(before);
  const [status, setStatus] = useState<MediaStatus>("backlog");
  /** The one picked from the results: its year and cover come along. */
  const [picked, setPicked] = useState<FoundMedia | null>(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; kind: MediaKind; items: FoundMedia[] | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const asked = query.trim();
  const words = MEDIA_WORDS[kind];

  useEffect(() => {
    if (asked.length < MIN_QUERY) return;
    let stale = false;
    const timer = setTimeout(async () => {
      const result = await findMedia(kind, asked).catch(() => null);
      if (!stale) setFound({ query: asked, kind, items: result?.ok ? result.data : null });
    }, TYPING_PAUSE_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [asked, kind]);

  function pick(choice: FoundMedia) {
    setTitle(choice.title);
    setCreator(choice.creator);
    setPicked(choice);
    setQuery("");
    setFound(null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(undefined);
    // What came from TMDB is marked, so it never passes for something he typed.
    const isTmdb = picked?.externalId.startsWith("tmdb:");
    const fromTmdb = isTmdb ? [...(picked!.year !== null ? (["year"] as const) : []), ...(creator !== "" && creator === picked!.creator ? (["creator"] as const) : [])] : undefined;
    const details = {
      title,
      creator,
      ...(length !== before && { [kind === "book" ? "pages" : "minutes"]: length === "" ? null : Number(length) }),
      ...(picked && { year: picked.year, externalId: picked.externalId, fromTmdb }),
    };
    try {
      const added = item ? null : await addMedia({ ...details, kind, status }, picked?.cover);
      const result = added ?? (await updateMedia(item!.id, details, picked?.cover));
      if (!result.ok) return setError(result.error);
      if (added?.ok && into !== undefined) {
        const placed = await addTitles(into, [added.data]);
        if (!placed.ok) return setError(placed.error);
      }
      pressField();
      onClose();
      if (!added?.ok) return;
      toast(`${title.trim()} added`);
      if (into === undefined) router.push(mediaHref({ id: added.data, kind }));
    } catch {
      setError("Couldn’t reach the server. Try again.");
    } finally {
      setSaving(false);
    }
  }

  const results = asked.length >= MIN_QUERY && found?.query === asked && found.kind === kind ? found.items : undefined;
  return (
    <Sheet open={open} onClose={onClose} title={`${item ? "Edit" : "Add a"} ${words.one}`} detent="large" primaryAction={{ label: saving ? "Saving…" : item ? "Save" : `Add ${words.one}`, form: FORM_ID, working: saving }}>
      <div className="flex flex-col gap-4">
        {!item && (
          <SegmentedControl
            name="media-kind"
            legend="Kind"
            hideLegend
            options={KIND_OPTIONS}
            value={kind}
            onChange={(next) => {
              setKind(next);
              setPicked(null);
            }}
          />
        )}
        <div>
          <label htmlFor="media-find" className="text-field-label mb-1.5 block">{item ? "Find its cover" : "Find it"}</label>
          <span className="relative block">
            <Search aria-hidden strokeWidth={1.8} className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-ink-3" />
            <input id="media-find" data-autofocus={!item || undefined} type="search" autoComplete="off" maxLength={200} placeholder={kind === "book" ? "Title or author" : "Title"} value={query} onChange={(e) => setQuery(e.target.value)} className={`${fieldClass} appearance-none pl-11 [&::-webkit-search-cancel-button]:hidden`} />
          </span>
          <div aria-live="polite">
            {results === null && <p className="text-small mt-1.5 text-ink-2">Can’t look {words.many.toLowerCase()} up now. Type it in below.</p>}
            {results?.length === 0 && <p className="text-small mt-1.5 text-ink-2">Not found. Type it in below.</p>}
            {results && results.length > 0 && (
              <ul aria-label="Found" className="mt-2 flex flex-col divide-y divide-line">
                {results.map((choice) => (
                  <li key={choice.externalId}>
                    <button type="button" onClick={() => pick(choice)} className="flex min-h-14 w-full flex-col justify-center rounded-field px-2 py-2 text-left hover:bg-row">
                      <span className="font-medium wrap-anywhere">{choice.title}</span>
                      <span className="text-small text-ink-2">{[choice.creator, choice.year].filter(Boolean).join(" · ")}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <form id={FORM_ID} onSubmit={submit} className="flex flex-col gap-4">
          <Field id="media-title" label="Title" strong required maxLength={200} autoComplete="off" value={title} onChange={(e) => { setTitle(e.target.value); setPicked(null); }} />
          <Field id="media-creator" label={words.creator} maxLength={120} autoComplete="off" placeholder="Optional" value={creator} onChange={(e) => setCreator(e.target.value)} />
          {item && <Field id="media-length" label={kind === "book" ? "Pages" : "Minutes, all of it"} figure type="number" inputMode="numeric" min={1} max={kind === "book" ? 20_000 : 200_000} placeholder="Optional" value={length} onChange={(e) => setLength(e.target.value)} />}
          {!item && <SegmentedControl name="media-status-new" legend="Where it goes" options={MEDIA_STATUSES.map((value) => ({ value, label: words.status[value] }))} value={status} onChange={setStatus} />}
          {picked?.cover && <p className="text-small text-ink-2">Its cover comes along.</p>}
          {error && <FieldError>{error}</FieldError>}
        </form>
      </div>
    </Sheet>
  );
}
