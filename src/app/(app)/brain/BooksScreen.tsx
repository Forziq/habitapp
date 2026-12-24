"use client";

import { BookOpen, Plus } from "lucide-react";
import Link from "next/link";
import { startTransition, useState } from "react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { useReading } from "@/components/Reading";
import { Section } from "@/components/Section";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { useOpenKey } from "@/components/useSheetDialog";
import { relativeDay } from "@/lib/dates";
import { dayCount, type ReadingPrompt } from "@/lib/media";
import { updateBook } from "@/server/actions/books";
import type { BookItem } from "@/server/services/books";
import { BookSheet } from "./BookSheet";
import { bookHref, Cover, Rating } from "./parts";

/** Two rows of covers on a phone's three columns, and one on desktop's six. */
const READ_SHOWN = 6;

/** Brain, for now his books: the one being read big, what still wants a summary, then what is to read and what is read. */
export function BooksScreen({ today, books, waiting }: { today: string; books: BookItem[]; waiting: ReadingPrompt[] }) {
  const { ask } = useReading();
  const [adding, setAdding] = useState(false);
  const [allRead, setAllRead] = useState(false);
  const sheetKey = useOpenKey(adding);
  const reading = books.filter((book) => book.status === "in_progress");
  const toRead = books.filter((book) => book.status === "backlog");
  const read = books.filter((book) => book.status === "done");
  const hero = reading.at(0) ?? toRead.at(0);
  const plus = <Plus aria-hidden strokeWidth={2} className="size-4.5" />;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Books"
        eyebrow="Brain"
        actions={books.length > 0 && <IconButton label="Add a book" onClick={() => setAdding(true)} icon={<Plus aria-hidden strokeWidth={2} className="size-5" />} />}
        desktopActions={books.length > 0 && <Button variant="quiet" size="small" onClick={() => setAdding(true)}>{plus}Add a book</Button>}
      />
      {books.length === 0 && (
        <EmptyState ring icon={BookOpen} title="No books yet" message="Link one to a reading habit, and each tick asks what you read.">
          <Button onClick={() => setAdding(true)}>{plus}Add a book</Button>
        </EmptyState>
      )}
      {hero && (
        <div className={`flex flex-col gap-6 ${waiting.length > 0 ? "desk:grid desk:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] desk:items-start" : ""}`}>
          <Hero book={hero} today={today} />
          {waiting.length > 0 && (
            <Section label="Still to write">
              <ListGroup label="Still to write">
                {waiting.map((prompt) => <ListRow key={`${prompt.habitId}-${prompt.taskId}-${prompt.date}`} title={relativeDay(prompt.date, today)} subtitle={`${prompt.book.title} · ${prompt.from}`} onClick={() => ask(prompt)} disclosure />)}
              </ListGroup>
            </Section>
          )}
        </div>
      )}
      {reading.length > 1 && <Shelf label="Also reading" books={reading.slice(1)} />}
      <Shelf label="To read" books={toRead.filter((book) => book !== hero)} />
      <Shelf label="Read" books={allRead ? read : read.slice(0, READ_SHOWN)} count={read.length} />
      {!allRead && read.length > READ_SHOWN && <Button variant="ghost" size="small" onClick={() => setAllRead(true)} className="self-start">Show all <span className="mono">{read.length}</span></Button>}
      <BookSheet key={sheetKey} open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}

function Hero({ book, today }: { book: BookItem; today: string }) {
  const { ask } = useReading();
  const toast = useToast();
  const [starting, setStarting] = useState(false);
  const reading = book.status === "in_progress";

  function start() {
    pressField();
    setStarting(true);
    startTransition(async () => {
      const result = await updateBook(book.id, { status: "in_progress" });
      setStarting(false);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  return (
    <Card as="section" hero aria-label={reading ? "Reading now" : "Next up"} className="flex flex-col gap-5 p-5 desk:p-7">
      <div className="flex gap-5">
        <Link href={bookHref(book.id)} tabIndex={-1} aria-hidden><Cover large cover={book.cover} className="w-24 desk:w-32" /></Link>
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="eyebrow">{reading ? "Reading now" : "Next up"}</h2>
          <Link href={bookHref(book.id)} className="mt-1 flex min-h-11 flex-col justify-center rounded-field">
            <span className="text-title line-clamp-3 wrap-anywhere">{book.title}</span>
            {book.author && <span className="mt-0.5 text-sm text-ink-2">{book.author}</span>}
          </Link>
          {reading && (
            <p className="mt-auto pt-3">
              <span className="block text-lg font-medium wrap-anywhere">{book.position || dayCount(book.daysRead)}</span>
              <span className="text-small text-ink-2">{[book.position && dayCount(book.daysRead), book.lastRead === null ? "nothing written yet" : book.lastRead === today ? "last one today" : `last one ${relativeDay(book.lastRead, today)}`].filter(Boolean).join(" · ")}</span>
            </p>
          )}
        </div>
      </div>
      {reading ? (
        <Button onClick={() => ask({ book, date: today, entry: null, anyDay: true })}><Plus aria-hidden strokeWidth={2} className="size-4.5" />Add what you read</Button>
      ) : (
        <Button working={starting} onClick={start}>{starting ? "Starting…" : "Start reading"}</Button>
      )}
    </Card>
  );
}

/** Covers in a grid, three on the phone and six on desktop. Nothing to show, no shelf. */
function Shelf({ label, books, count = books.length }: { label: string; books: BookItem[]; count?: number }) {
  if (books.length === 0) return null;
  return (
    <Section label={label} aside={<span className="mono">{count}</span>}>
      <ul className="grid grid-cols-3 gap-x-3 gap-y-5 desk:grid-cols-6 desk:gap-x-5">
        {books.map((book) => (
          <li key={book.id}>
            <Link href={bookHref(book.id)} className="flex min-w-0 flex-col gap-2 rounded-field">
              <Cover cover={book.cover} className="w-full" />
              <span className="line-clamp-2 text-sm font-medium wrap-anywhere">{book.title}</span>
              {book.rating !== null && <Rating value={book.rating} />}
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}
