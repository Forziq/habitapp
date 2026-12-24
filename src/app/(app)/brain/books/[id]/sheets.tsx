"use client";

import { startTransition, useOptimistic, useState, type FormEvent } from "react";
import { Field, FieldError } from "@/components/Field";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Sheet } from "@/components/Sheet";
import { PickMark } from "@/components/Tick";
import { useToast } from "@/components/Toast";
import { TAKE_MAX } from "@/lib/media";
import { linkHabit, linkTask, updateBook } from "@/server/actions/books";
import type { BookItem } from "@/server/services/books";
import type { possibleSources } from "@/server/services/reading";
import { RatingField } from "../../parts";

const FINISH_FORM = "finish-form";

/** What he made of a book he has read. Both are optional. */
export function FinishSheet({ open, book, onClose }: { open: boolean; book: BookItem; onClose: () => void }) {
  const [rating, setRating] = useState(book.rating);
  const [take, setTake] = useState(book.take);
  const [error, setError] = useState<string>();

  async function submit(event: FormEvent) {
    event.preventDefault();
    const result = await updateBook(book.id, { rating, take });
    if (result.ok) onClose();
    else setError(result.error);
  }

  return (
    <Sheet open={open} onClose={onClose} title="How was it?" intro={book.title} primaryAction={{ label: "Save", form: FINISH_FORM }} secondaryAction={{ label: "Not now", onClick: onClose }}>
      <form id={FINISH_FORM} onSubmit={submit} className="flex flex-col gap-4">
        <RatingField value={rating} onChange={setRating} />
        <Field id="book-take" label="One line about it" maxLength={TAKE_MAX} autoComplete="off" placeholder="Optional" value={take} onChange={(e) => setTake(e.target.value)} />
        {error && <FieldError>{error}</FieldError>}
      </form>
    </Sheet>
  );
}

/** Every habit and repeating task, to tick the ones that are about this book. Each change is saved at once. */
export function LinkSheet({ open, bookId, possible, onClose }: { open: boolean; bookId: number; possible: ReturnType<typeof possibleSources>; onClose: () => void }) {
  const toast = useToast();
  const [linked, show] = useOptimistic(
    new Map<string, number | null>([...possible.habits.map((habit) => [`habit-${habit.id}`, habit.bookId] as const), ...possible.tasks.map((task) => [`task-${task.id}`, task.bookId] as const)]),
    (state, [key, value]: [string, number | null]) => new Map(state).set(key, value),
  );

  function toggle(kind: "habit" | "task", id: number) {
    const key = `${kind}-${id}`;
    const next = linked.get(key) === bookId ? null : bookId;
    startTransition(async () => {
      show([key, next]);
      const result = await (kind === "habit" ? linkHabit(id, next) : linkTask(id, next));
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  const row = (kind: "habit" | "task", id: number, name: string) => {
    const at = linked.get(`${kind}-${id}`);
    const picked = at === bookId;
    return (
      <ListRow
        key={id}
        title={name}
        subtitle={at != null && !picked ? "About another book now" : undefined}
        leading={<PickMark picked={picked} />}
        trailing={<span className="sr-only">{picked ? "Linked" : "Not linked"}</span>}
        onClick={() => toggle(kind, id)}
      />
    );
  };

  return (
    <Sheet open={open} onClose={onClose} title="Link a habit or task" intro="Each tick then asks what you read" secondaryAction={{ label: "Done", onClick: onClose }}>
      <div className="flex flex-col gap-5">
        {possible.habits.length > 0 && (
          <div>
            <h3 className="eyebrow mb-1 text-ink-2!">Habits</h3>
            <ListGroup label="Habits">{possible.habits.map((habit) => row("habit", habit.id, habit.name))}</ListGroup>
          </div>
        )}
        {possible.tasks.length > 0 && (
          <div>
            <h3 className="eyebrow mb-1 text-ink-2!">Repeating tasks</h3>
            <ListGroup label="Repeating tasks">{possible.tasks.map((task) => row("task", task.id, task.title))}</ListGroup>
          </div>
        )}
        {possible.habits.length + possible.tasks.length === 0 && <p className="text-sm text-ink-2">No habits or repeating tasks yet.</p>}
      </div>
    </Sheet>
  );
}
