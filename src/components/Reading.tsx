"use client";

import { createContext, useCallback, useContext, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { relativeDay } from "@/lib/dates";
import { BOOK_STATUS_LABELS, POSITION_MAX, SUMMARY_MAX, type BookRef, type ReadingPrompt } from "@/lib/media";
import { logReading, updateReading } from "@/server/actions/books";
import { Field, FieldError } from "./Field";
import { Sheet } from "./Sheet";
import { pressField } from "./shell/press";
import { useToast } from "./Toast";

/** A summary to write: for a tick, for any day by hand, or an entry to change. */
type Ask = Pick<ReadingPrompt, "book" | "date" | "entry"> & {
  habitId?: number | null;
  taskId?: number | null;
  /** The entry to change. */
  entryId?: number;
  /** Lets the day be chosen. */
  anyDay?: boolean;
};

type Reading = {
  /** Asks what was read, unless there is nothing to ask. */
  ask: (prompt: Ask | null) => void;
  /** Books a habit or task can be linked to. */
  books: BookRef[];
};

const ReadingContext = createContext<Reading>({ ask: () => {}, books: [] });

export function useReading(): Reading {
  return useContext(ReadingContext);
}

const FORM_ID = "reading-form";
/** What was typed and not saved, in case the sheet is swiped away by mistake. */
const drafts = new Map<string, { summary: string; position: string }>();
const keyOf = ({ entryId, habitId, taskId, book, date }: Ask) => (entryId ? `entry-${entryId}` : habitId ? `habit-${habitId}-${date}` : taskId ? `task-${taskId}` : `book-${book.id}`);

/**
 * Asks what was read after a habit or task about a book is done. The tick is saved already, so "Not now" costs
 * nothing: the day then waits on the book's page.
 */
export function ReadingProvider({ today, books, children }: { today: string; books: BookRef[]; children: ReactNode }) {
  // Two ticks in a row are asked about one after the other.
  const [queue, setQueue] = useState<Ask[]>([]);
  const [saving, setSaving] = useState(false);
  const current = queue.at(0);

  const ask = useCallback((prompt: Ask | null) => {
    if (!prompt) return;
    setQueue((asks) => (asks.some((other) => keyOf(other) === keyOf(prompt)) ? asks : [...asks, prompt]));
  }, []);
  const next = () => setQueue((asks) => asks.slice(1));
  const value = useMemo(() => ({ ask, books }), [ask, books]);

  return (
    <ReadingContext.Provider value={value}>
      {children}
      <Sheet
        open={current !== undefined}
        onClose={next}
        title="What did you read?"
        intro={current && `${current.book.title}${current.anyDay ? "" : ` · ${relativeDay(current.date, today)}`}`}
        primaryAction={{ label: saving ? "Saving…" : "Save", form: FORM_ID, working: saving }}
        secondaryAction={{ label: current?.entryId || current?.anyDay ? "Cancel" : "Not now", onClick: next }}
      >
        {current && <ReadingForm key={keyOf(current)} asked={current} today={today} onSaving={setSaving} onSaved={next} />}
      </Sheet>
    </ReadingContext.Provider>
  );
}

function ReadingForm({ asked, today, onSaving, onSaved }: { asked: Ask; today: string; onSaving: (saving: boolean) => void; onSaved: () => void }) {
  const toast = useToast();
  const key = keyOf(asked);
  const [text, setText] = useState(() => drafts.get(key) ?? asked.entry ?? { summary: "", position: "" });
  const [date, setDate] = useState(asked.date);
  const [error, setError] = useState<string>();

  function type(change: Partial<typeof text>) {
    const typed = { ...text, ...change };
    setText(typed);
    drafts.set(key, typed);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (text.summary.trim() === "") return setError("Write what you read first.");
    setError(undefined);
    onSaving(true);
    try {
      const result = asked.entryId
        ? await updateReading(asked.entryId, text)
        : await logReading({ bookId: asked.book.id, date, ...text, ...(asked.habitId && { habitId: asked.habitId }), ...(asked.taskId && { taskId: asked.taskId }) });
      if (!result.ok) return setError(result.error);
      drafts.delete(key);
      pressField();
      toast(asked.entryId ? "Changed" : `Kept with ${asked.book.title}`);
      onSaved();
    } catch {
      setError("Couldn’t reach the server. Your words are still here.");
    } finally {
      onSaving(false);
    }
  }

  return (
    <form id={FORM_ID} onSubmit={submit} className="flex flex-col gap-4">
      {asked.anyDay && <Field id="reading-day" label="Day" type="date" figure required max={today} value={date} onChange={(e) => setDate(e.target.value)} />}
      <Field
        as="textarea"
        id="reading-summary"
        label="In your own words"
        data-autofocus
        rows={6}
        maxLength={SUMMARY_MAX}
        value={text.summary}
        onChange={(e) => type({ summary: e.target.value })}
      />
      <Field id="reading-position" label="Where you got to" maxLength={POSITION_MAX} autoComplete="off" placeholder="Chapter 7" value={text.position} onChange={(e) => type({ position: e.target.value })} />
      {error && <FieldError>{error}</FieldError>}
    </form>
  );
}

/** Which book a habit or task is about. Not shown while there is none to choose. */
export function BookField({ id, value, linked, note, onChange }: { id: string; value: number | null; linked: BookRef | null; note: string; onChange: (bookId: number | null) => void }) {
  const { books } = useReading();
  // One that has been read since still shows.
  const options = linked && !books.some((book) => book.id === linked.id) ? [linked, ...books] : books;
  if (options.length === 0) return null;
  return (
    <div>
      <Field as="select" id={id} label="Book" value={value ?? ""} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}>
        <option value="">No book</option>
        {options.map((book) => <option key={book.id} value={book.id}>{book.title}{book.status === "done" ? ` (${BOOK_STATUS_LABELS.done.toLowerCase()})` : ""}</option>)}
      </Field>
      {value !== null && <p className="text-small mt-1.5 text-ink-2">{note}</p>}
    </div>
  );
}
