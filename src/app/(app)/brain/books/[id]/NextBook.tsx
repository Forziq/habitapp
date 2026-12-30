"use client";

import { BookOpen, Pause } from "lucide-react";
import { startTransition, useState, type FormEvent } from "react";
import { Button } from "@/components/Button";
import { Field, FieldError } from "@/components/Field";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { useOpenKey } from "@/components/useSheetDialog";
import { MEDIA_WORDS, type BookRef } from "@/lib/media";
import { linkNextBook } from "@/server/actions/books";
import type { HabitSummary } from "@/server/services/habits";
import { PauseSheet } from "../../../habits/[id]/HabitPanels";

const NEW_FORM = "next-book-form";

type Props = { open: boolean; today: string; bookId: number; habits: HabitSummary[]; next: BookRef[]; onClose: () => void };

/** A habit was about a book that is read now: what it's about next, or a pause until he knows. */
export function NextBookSheet({ open, today, bookId, habits, next, onClose }: Props) {
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [pausing, setPausing] = useState(false);
  const pauseKey = useOpenKey(pausing);
  const names = habits.map((habit) => habit.name).join(" and ");

  function pick(choice: { bookId: number } | { title: string }, name: string) {
    setSaving(true);
    startTransition(async () => {
      const result = await linkNextBook(bookId, choice);
      setSaving(false);
      if (!result.ok) return setError(result.error);
      onClose();
      pressField();
      toast(`${names}: ${name} next`);
    });
  }

  function add(event: FormEvent) {
    event.preventDefault();
    if (title.trim()) pick({ title }, title.trim());
  }

  return (
    <>
      <Sheet open={open && !pausing} onClose={onClose} title="What’s the next book?" intro={`For ${names}`} secondaryAction={{ label: "Not now", onClick: onClose }}>
        <div className="flex flex-col gap-5">
          {next.length > 0 && (
            <ListGroup label="Your books">
              {next.map((book) => (
                <ListRow key={book.id} leading={<BookOpen aria-hidden strokeWidth={1.8} className="size-5 text-ink-2" />} title={book.title} subtitle={MEDIA_WORDS.book.status[book.status]} chevron={false} onClick={() => pick({ bookId: book.id }, book.title)} />
              ))}
            </ListGroup>
          )}
          <form id={NEW_FORM} onSubmit={add} className="flex items-end gap-2">
            <Field id="next-book" label="A new one" maxLength={200} autoComplete="off" placeholder="Its title" value={title} onChange={(event) => setTitle(event.target.value)} className="min-w-0 flex-1" />
            <Button type="submit" disabled={saving || title.trim() === ""}>{saving ? "Saving…" : "Add"}</Button>
          </form>
          {error && <FieldError>{error}</FieldError>}
          {/* Habits about the same book mostly share a streak, so one of them stands for both. */}
          {habits.length > 0 && <Button variant="quiet" onClick={() => setPausing(true)} className="w-full"><Pause aria-hidden strokeWidth={1.8} className="size-4.5" /><span className="min-w-0 truncate">Pause {habits[0].name}</span></Button>}
        </div>
      </Sheet>
      {habits.length > 0 && <PauseSheet key={pauseKey} habit={habits[0]} today={today} open={open && pausing} onClose={() => { setPausing(false); onClose(); }} />}
    </>
  );
}
