"use client";

import { BookOpen, CircleCheck, Pencil, Plus, Repeat, Trash2 } from "lucide-react";
import { startTransition, useState } from "react";
import { Button } from "@/components/Button";
import { CountUp } from "@/components/CountUp";
import { Card } from "@/components/Card";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Menu } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { PosterLook } from "@/components/PosterLook";
import { useReading } from "@/components/Reading";
import { Section } from "@/components/Section";
import { SegmentedControl } from "@/components/SegmentedControl";
import { useToast } from "@/components/Toast";
import { useOpenKey } from "@/components/useSheetDialog";
import { fullDate, relativeDay } from "@/lib/dates";
import { MEDIA_STATUSES, MEDIA_WORDS, type Background, type BookRef } from "@/lib/media";
import { deleteReading, restoreReading } from "@/server/actions/books";
import type { StandsIn } from "@/server/queries";
import type { HabitSummary } from "@/server/services/habits";
import type { TitleLook } from "@/server/services/media-scenes";
import type { BookDetail, possibleSources, ReadingEntry } from "@/server/services/reading";
import { useBackground } from "../../Background";
import { MediaSheet } from "../../MediaSheet";
import { Cover } from "../../parts";
import { StandsInNote, wayBack } from "../../StandsIn";
import { useTitle } from "../../useTitle";
import { FinishSheet, Verdict } from "../../Verdict";
import { useDetailsComing, WhichOne } from "../../WhichOne";
import { LinkSheet } from "./LinkSheet";
import { NextBookSheet } from "./NextBook";

const LOG_SHOWN = 20;
/** Longer than this, an entry folds. */
const LONG_ENTRY = 420;
const WORDS = MEDIA_WORDS.book.status;
const STATUS_OPTIONS = MEDIA_STATUSES.map((value) => ({ value, label: WORDS[value] }));

type Props = { today: string; book: BookDetail; look: TitleLook | null; background: Background | null; possible: ReturnType<typeof possibleSources>; /** Habits about it. */ about: HabitSummary[]; /** Books one could be about next. */ next: BookRef[] } & StandsIn;

/** One book: where he is with it, what still wants a summary, everything he wrote, and what asks about it. */
export function BookScreen({ today, book, look, background: drawn, possible, about, next, collections, from }: Props) {
  const toast = useToast();
  const { ask } = useReading();
  const back = wayBack({ from }, "/brain/media?kind=book");
  const { status, move, remove, finishing, setFinishing } = useTitle(book, back.href);
  useDetailsComing(book.detailsState === "waiting");
  const [editing, setEditing] = useState(false);
  const [linking, setLinking] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [allShown, setAllShown] = useState(false);
  const editKey = useOpenKey(editing);
  const finishKey = useOpenKey(finishing);
  const chooseKey = useOpenKey(choosing);
  const background = useBackground(book, drawn);
  const done = status === "done";
  const { habits, tasks } = book.sources;
  // It's read, and a habit still goes by it.
  const needsNext = done && about.length > 0;

  function removeEntry(entry: ReadingEntry) {
    startTransition(async () => {
      const result = await deleteReading(entry.id);
      if (!result.ok) return toast(result.error, { tone: "error" });
      toast("Entry deleted", { action: { label: "Undo", onClick: () => void restoreReading(entry.id).then((undone) => !undone.ok && toast(undone.error, { tone: "error" })) } });
    });
  }

  const dates = done && book.finishedOn ? `Finished ${fullDate(book.finishedOn)}` : book.startedOn ? `Started ${fullDate(book.startedOn)}` : null;

  return (
    <div className="flex flex-col gap-6">
      <PosterLook look={look} />
      <PageHeader
        title={book.title}
        back={back}
        subtitle={[book.creator, book.year, book.pages && `${book.pages} pages`].filter(Boolean).join(" · ") || undefined}
        actions={
          <>
            <IconButton label="Edit" onClick={() => setEditing(true)} icon={<Pencil aria-hidden strokeWidth={1.8} className="size-4.5" />} />
            <Menu label="More actions" items={[...background.items, { label: "Delete", icon: Trash2, tone: "danger", onSelect: remove }]} />
          </>
        }
      />
      <div className="flex flex-col gap-6 desk:grid desk:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] desk:items-start">
        <div className="flex min-w-0 flex-col gap-6 max-desk:contents">
          <Card as="section" hero aria-label="Where you are" className="flex flex-col gap-5 p-5 desk:p-7">
            <div className="flex gap-5">
              <Cover large kind="book" cover={book.cover} className="w-28" />
              <div className="flex min-w-0 flex-1 flex-col justify-end">
                {book.daysRead > 0 ? (
                  <>
                    <p className="mono text-[3.25rem] font-medium leading-none tracking-[-0.03em]"><CountUp text={String(book.daysRead)} /></p>
                    <p className="mt-1 text-sm text-ink-2">{book.daysRead === 1 ? "day" : "days"} written about</p>
                    {book.position && <p className="mt-3 font-medium wrap-anywhere">{book.position}</p>}
                  </>
                ) : (
                  <p className="text-title">{WORDS[status]}</p>
                )}
                {dates && <p className="text-small text-ink-2">{dates}</p>}
              </div>
            </div>
            <SegmentedControl name="book-now" legend="Status" hideLegend options={STATUS_OPTIONS} value={status} onChange={move} />
            {done ? (
              <Verdict item={book} onWrite={() => setFinishing(true)} />
            ) : (
              <Button onClick={() => ask({ book, date: today, entry: null, anyDay: true })}><Plus aria-hidden strokeWidth={2} className="size-4.5" />Add what you read</Button>
            )}
            {needsNext && <Button variant="quiet" onClick={() => setChoosing(true)}><BookOpen aria-hidden strokeWidth={1.8} className="size-4.5" /><span className="min-w-0 truncate">Next book for {about[0].name}</span></Button>}
            <StandsInNote collections={collections} from={from} />
          </Card>
          {book.detailsState === "unsure" && <WhichOne items={[book]} />}
          <div className="max-desk:order-1">
            <Section label="Asks what you read">
              <ListGroup label="Asks what you read">
                {habits.map((habit) => <ListRow key={`habit-${habit.id}`} leading={<Repeat aria-hidden strokeWidth={1.8} className="size-5 text-ink-2" />} title={habit.name} subtitle="Habit" href={`/habits/${habit.id}`} />)}
                {tasks.map((task) => <ListRow key={`task-${task.id}`} leading={<CircleCheck aria-hidden strokeWidth={1.8} className="size-5 text-ink-2" />} title={task.title} subtitle={task.repeats ? "Repeating task" : "Task"} href={`/tasks/${task.listId}?task=${task.id}`} />)}
                <ListRow title={<span className="text-accent">Link a habit or task</span>} subtitle={habits.length + tasks.length === 0 ? "Each tick then asks what you read" : undefined} leading={<Plus aria-hidden strokeWidth={2} className="size-5 text-accent" />} onClick={() => setLinking(true)} />
              </ListGroup>
            </Section>
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          {book.waiting.length > 0 && (
            <Section label="Still to write">
              <ListGroup label="Still to write">
                {book.waiting.map((prompt) => <ListRow key={`${prompt.habitId}-${prompt.taskId}-${prompt.date}`} title={relativeDay(prompt.date, today)} subtitle={prompt.from} onClick={() => ask(prompt)} disclosure />)}
              </ListGroup>
            </Section>
          )}
          <Section label="What you wrote" aside={book.log.length > 0 && <span className="mono">{book.log.length}</span>}>
            {book.log.length === 0 ? (
              <Card className="p-5"><p className="text-sm text-ink-2">{done ? "Nothing written about this one." : "Nothing yet. It starts with your first tick."}</p></Card>
            ) : (
              <ul aria-label="What you wrote" className="glass flex flex-col divide-y divide-line rounded-panel">
                {(allShown ? book.log : book.log.slice(0, LOG_SHOWN)).map((entry) => (
                  <Entry key={entry.id} entry={entry} today={today} onDelete={() => removeEntry(entry)} onEdit={() => ask({ book, date: entry.date, entryId: entry.id, entry: { summary: entry.summary, position: entry.position } })} />
                ))}
              </ul>
            )}
            {!allShown && book.log.length > LOG_SHOWN && <Button variant="ghost" size="small" onClick={() => setAllShown(true)} className="self-start">Show all <span className="mono">{book.log.length}</span></Button>}
          </Section>
        </div>
      </div>
      <MediaSheet key={`edit-${editKey}`} open={editing} item={book} onClose={() => setEditing(false)} />
      {background.sheet}
      <FinishSheet key={`finish-${finishKey}`} open={finishing} item={book} onClose={() => {
        setFinishing(false);
        if (about.length > 0) setChoosing(true);
      }} />
      <NextBookSheet key={`next-${chooseKey}`} open={choosing} today={today} bookId={book.id} habits={about} next={next} onClose={() => setChoosing(false)} />
      <LinkSheet open={linking} bookId={book.id} possible={possible} onClose={() => setLinking(false)} />
    </div>
  );
}

function Entry({ entry, today, onEdit, onDelete }: { entry: ReadingEntry; today: string; onEdit: () => void; onDelete: () => void }) {
  const long = entry.summary.length > LONG_ENTRY || entry.summary.split("\n").length > 8;
  const [whole, setWhole] = useState(!long);
  return (
    <li className="px-5 py-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 pt-1">
          <h3 className="font-medium wrap-anywhere">{relativeDay(entry.date, today)}{entry.position && <span className="font-normal text-ink-2"> · {entry.position}</span>}</h3>
          {entry.from && <p className="text-small text-ink-2">{entry.from}</p>}
        </div>
        <Menu label={`Entry of ${relativeDay(entry.date, today)}`} items={[{ label: "Edit", icon: Pencil, onSelect: onEdit }, { label: "Delete", icon: Trash2, tone: "danger", onSelect: onDelete }]} />
      </div>
      <p className={`mt-2 max-w-[68ch] whitespace-pre-line leading-relaxed wrap-anywhere ${whole ? "" : "line-clamp-6"}`}>{entry.summary}</p>
      {!whole && <Button variant="ghost" size="small" onClick={() => setWhole(true)} className="-ml-3.5">Read on</Button>}
    </li>
  );
}
