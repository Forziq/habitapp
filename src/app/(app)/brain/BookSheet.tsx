"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Field, FieldError, fieldClass } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { BOOK_STATUS_LABELS, type MediaStatus } from "@/lib/media";
import { addBook, findBooks, updateBook } from "@/server/actions/books";
import type { FoundBook } from "@/server/book-lookup";
import type { BookItem } from "@/server/services/books";
import { bookHref } from "./parts";

const FORM_ID = "book-form";
const TYPING_PAUSE_MS = 400;
const MIN_QUERY = 3;
export const STATUS_OPTIONS = (["backlog", "in_progress", "done"] as const).map((value) => ({ value, label: BOOK_STATUS_LABELS[value] }));

/** Finds a book by its name and fills in the rest, or takes it typed. Also changes one that's there. */
export function BookSheet({ open, book, onClose }: { open: boolean; book?: BookItem; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [title, setTitle] = useState(book?.title ?? "");
  const [author, setAuthor] = useState(book?.author ?? "");
  const [status, setStatus] = useState<MediaStatus>("backlog");
  /** The one picked from the results: its year and cover come along. */
  const [picked, setPicked] = useState<FoundBook | null>(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; books: FoundBook[] | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const asked = query.trim();

  useEffect(() => {
    if (asked.length < MIN_QUERY) return;
    let stale = false;
    const timer = setTimeout(async () => {
      const result = await findBooks(asked).catch(() => null);
      if (!stale) setFound({ query: asked, books: result?.ok ? result.data : null });
    }, TYPING_PAUSE_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [asked]);

  function pick(choice: FoundBook) {
    setTitle(choice.title);
    setAuthor(choice.author);
    setPicked(choice);
    setQuery("");
    setFound(null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(undefined);
    const details = { title, author, ...(picked && { year: picked.year, externalId: picked.externalId }) };
    try {
      const added = book ? null : await addBook({ ...details, status }, picked?.coverId);
      const result = added ?? (await updateBook(book!.id, details, picked?.coverId));
      if (!result.ok) return setError(result.error);
      pressField();
      onClose();
      if (!added?.ok) return;
      toast(`${title.trim()} added`);
      router.push(bookHref(added.data));
    } catch {
      setError("Couldn’t reach the server. Try again.");
    } finally {
      setSaving(false);
    }
  }

  const results = asked.length >= MIN_QUERY && found?.query === asked ? found.books : undefined;
  return (
    <Sheet open={open} onClose={onClose} title={book ? "Edit book" : "Add a book"} detent="large" primaryAction={{ label: saving ? "Saving…" : book ? "Save" : "Add book", form: FORM_ID, working: saving }}>
      <div className="flex flex-col gap-4">
        <div>
          <label htmlFor="book-find" className="text-field-label mb-1.5 block">{book ? "Find its cover" : "Find it"}</label>
          <span className="relative block">
            <Search aria-hidden strokeWidth={1.8} className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-ink-3" />
            <input id="book-find" data-autofocus={!book || undefined} type="search" autoComplete="off" maxLength={200} placeholder="Title or author" value={query} onChange={(e) => setQuery(e.target.value)} className={`${fieldClass} appearance-none pl-11 [&::-webkit-search-cancel-button]:hidden`} />
          </span>
          <div aria-live="polite">
            {results === null && <p className="text-small mt-1.5 text-ink-2">Can’t look books up now. Type it in below.</p>}
            {results?.length === 0 && <p className="text-small mt-1.5 text-ink-2">Not found. Type it in below.</p>}
            {results && results.length > 0 && (
              <ul aria-label="Found" className="mt-2 flex flex-col divide-y divide-line">
                {results.map((choice) => (
                  <li key={choice.externalId}>
                    <button type="button" onClick={() => pick(choice)} className="flex min-h-14 w-full flex-col justify-center rounded-field px-2 py-2 text-left hover:bg-row">
                      <span className="font-medium wrap-anywhere">{choice.title}</span>
                      <span className="text-small text-ink-2">{[choice.author, choice.year].filter(Boolean).join(" · ")}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <form id={FORM_ID} onSubmit={submit} className="flex flex-col gap-4">
          <Field id="book-title" label="Title" strong required maxLength={200} autoComplete="off" value={title} onChange={(e) => { setTitle(e.target.value); setPicked(null); }} />
          <Field id="book-author" label="Author" maxLength={120} autoComplete="off" placeholder="Optional" value={author} onChange={(e) => setAuthor(e.target.value)} />
          {!book && <SegmentedControl name="book-status" legend="Where it goes" options={STATUS_OPTIONS} value={status} onChange={setStatus} />}
          {picked?.coverId && <p className="text-small text-ink-2">Its cover comes along.</p>}
          {error && <FieldError>{error}</FieldError>}
        </form>
      </div>
    </Sheet>
  );
}
