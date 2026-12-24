"use client";

import { Dices, Layers, Plus, UserRound } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { startTransition, useState } from "react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Chip } from "@/components/Chip";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { MEDIA_ICONS } from "@/components/media-icons";
import { PageHeader } from "@/components/PageHeader";
import { useReading } from "@/components/Reading";
import { Section } from "@/components/Section";
import { SegmentedControl } from "@/components/SegmentedControl";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { useOpenKey } from "@/components/useSheetDialog";
import { relativeDay } from "@/lib/dates";
import { dayCount, MEDIA_KIND_NAMES, MEDIA_KINDS, MEDIA_STATUS_LABELS, MEDIA_STATUSES, MEDIA_WORDS, mediaHref, type MediaKind, type MediaStatus, type ReadingPrompt } from "@/lib/media";
import { updateMedia } from "@/server/actions/media";
import { inDays } from "@/lib/people";
import type { ShelfItem } from "@/server/services/books";
import type { ComingBirthday } from "@/server/services/people";
import { MediaSheet } from "./MediaSheet";
import { Cover, Rating, startedText } from "./parts";
import { FinishSheet } from "./Verdict";

/** Eight rows of covers on the phone, four on desktop. */
const SHOWN = 24;
/** All five on one line of the phone. */
const KIND_CHIP = "max-desk:flex-auto max-desk:px-2!";

function anyOf<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

/** Which kind and which shelf are open is in the address, so coming back from a title's page finds them again. */
function useShelf() {
  const params = useSearchParams();
  const open = (changes: { kind?: MediaKind | null; status?: MediaStatus | null }) => {
    const next = new URLSearchParams(params ?? undefined);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    window.history.replaceState(null, "", next.size > 0 ? `/brain?${next}` : "/brain");
  };
  return { kind: MEDIA_KINDS.find((kind) => kind === params?.get("kind")) ?? null, asked: MEDIA_STATUSES.find((status) => status === params?.get("status")), open };
}

/** Media, Brain's first page: his films, shows, books and games, what he's at or what's next big, then the shelves. */
export function MediaScreen({ today, items, waiting, people }: { today: string; items: ShelfItem[]; waiting: ReadingPrompt[]; people: { count: number; coming: ComingBirthday[] } }) {
  const { ask } = useReading();
  const { kind, asked, open } = useShelf();
  const [adding, setAdding] = useState(false);
  const [finishing, setFinishing] = useState<ShelfItem | null>(null);
  const [drawn, setDrawn] = useState<number | null>(null);
  const [allShown, setAllShown] = useState(false);
  const addKey = useOpenKey(adding);
  const finishKey = useOpenKey(finishing !== null);

  const mine = kind ? items.filter((item) => item.kind === kind) : items;
  const on = (status: MediaStatus) => mine.filter((item) => item.status === status);
  const backlog = on("backlog");
  const hero = on("in_progress").at(0) ?? backlog.find((item) => item.id === drawn) ?? backlog.at(0);
  const status = asked ?? MEDIA_STATUSES.find((one) => on(one).length > 0) ?? "backlog";
  const shelf = on(status);
  const labels = kind ? MEDIA_WORDS[kind].status : MEDIA_STATUS_LABELS;
  const toWrite = kind === null || kind === "book" ? waiting : [];
  const others = backlog.filter((item) => item !== hero).slice(0, 3);
  const beside = toWrite.length > 0 || others.length > 0;
  const addLabel = kind ? `Add a ${MEDIA_WORDS[kind].one}` : "Add something";
  const plus = <Plus aria-hidden strokeWidth={2} className="size-4.5" />;

  function choose(next: MediaKind | null) {
    setDrawn(null);
    setAllShown(false);
    open({ kind: next, status: null });
  }

  function drawAnother() {
    setDrawn(anyOf(backlog.filter((item) => item !== hero)).id);
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Media"
        eyebrow="Brain"
        actions={mine.length > 0 && <IconButton label={addLabel} onClick={() => setAdding(true)} icon={<Plus aria-hidden strokeWidth={2} className="size-5" />} />}
        desktopActions={mine.length > 0 && <Button variant="quiet" size="small" onClick={() => setAdding(true)}>{plus}{addLabel}</Button>}
      />
      <PeopleDoor {...people} />
      {items.length > 0 && (
        <div role="group" aria-label="Kind" className="flex gap-1.5 desk:gap-2">
          <Chip className={KIND_CHIP} selected={kind === null} onClick={() => choose(null)}>All</Chip>
          {MEDIA_KINDS.map((one) => <Chip key={one} className={KIND_CHIP} selected={kind === one} onClick={() => choose(one)}>{MEDIA_WORDS[one].many}</Chip>)}
        </div>
      )}
      {mine.length === 0 && (
        <EmptyState
          ring
          icon={kind ? MEDIA_ICONS[kind] : Layers}
          title={kind ? `No ${MEDIA_WORDS[kind].many.toLowerCase()} yet` : "Nothing here yet"}
          message={kind === "book" ? "Link one to a reading habit, and each tick asks what you read." : kind ? undefined : "Films, shows, books and games: what’s next, and what you made of the rest."}
        >
          <Button onClick={() => setAdding(true)}>{plus}{addLabel}</Button>
        </EmptyState>
      )}
      {(hero || toWrite.length > 0) && (
        <div className={`flex flex-col gap-6 ${hero && beside ? "desk:grid desk:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] desk:items-start" : ""}`}>
          {hero && <Hero key={hero.id} item={hero} today={today} onAnother={hero.status === "backlog" && backlog.length > 1 ? drawAnother : undefined} onDone={() => setFinishing(hero)} />}
          {toWrite.length > 0 && (
            <Section label="Still to write">
              <ListGroup label="Still to write">
                {toWrite.map((prompt) => <ListRow key={`${prompt.habitId}-${prompt.taskId}-${prompt.date}`} title={relativeDay(prompt.date, today)} subtitle={`${prompt.book.title} · ${prompt.from}`} onClick={() => ask(prompt)} disclosure />)}
              </ListGroup>
            </Section>
          )}
          {hero && toWrite.length === 0 && others.length > 0 && (
            <Section label={hero.status === "backlog" ? "Or one of these" : "Next up"} className="max-desk:hidden">
              <ul className="grid grid-cols-3 gap-5">{others.map((item) => <Tile key={item.id} item={item} />)}</ul>
            </Section>
          )}
        </div>
      )}
      {mine.length > 0 && (
        <Section label="Shelves" title={kind ? `Your ${MEDIA_WORDS[kind].many.toLowerCase()}` : "Your shelves"}>
          <SegmentedControl
            name="media-status"
            legend="Shelf"
            hideLegend
            className="desk:max-w-md"
            options={MEDIA_STATUSES.map((value) => ({ value, label: <span>{labels[value]} <span className="mono text-ink-2">{on(value).length}</span></span> }))}
            value={status}
            onChange={(value) => {
              setAllShown(false);
              open({ status: value });
            }}
          />
          {shelf.length === 0 ? (
            <p className="px-1 py-6 text-center text-sm text-ink-2">Nothing here.</p>
          ) : (
            <ul aria-label={labels[status]} className="mt-2.5 grid grid-cols-3 gap-x-3 gap-y-5 desk:grid-cols-6 desk:gap-x-5">
              {(allShown ? shelf : shelf.slice(0, SHOWN)).map((item) => (
                <Tile key={item.id} item={item} named={!kind} />
              ))}
            </ul>
          )}
          {!allShown && shelf.length > SHOWN && <Button variant="ghost" size="small" onClick={() => setAllShown(true)} className="self-start">Show all <span className="mono">{shelf.length}</span></Button>}
        </Section>
      )}
      <MediaSheet key={`add-${addKey}`} open={adding} kind={kind ?? "film"} onClose={() => setAdding(false)} />
      {finishing && <FinishSheet key={`finish-${finishKey}`} open item={finishing} onClose={() => setFinishing(null)} />}
    </div>
  );
}

/** The way to People where the sidebar doesn't list it. */
function PeopleDoor({ count, coming: [next] }: { count: number; coming: ComingBirthday[] }) {
  return (
    <ListGroup label="People" className="wide:hidden">
      <ListRow
        href="/brain/people"
        leading={<span className="grid size-10 place-items-center rounded-field bg-row text-ink-2"><UserRound aria-hidden strokeWidth={1.8} className="size-5" /></span>}
        title="People"
        subtitle={next ? `${next.name}’s birthday ${inDays(next.daysLeft)}` : count === 0 ? "Who you know, and what to remember" : count === 1 ? "1 person" : `${count} people`}
      />
    </ListGroup>
  );
}

/** A cover with its title, and its stars once it's done. */
function Tile({ item, named = false }: { item: ShelfItem; /** Says what kind it is. */ named?: boolean }) {
  return (
    <li>
      <Link href={mediaHref(item)} className="flex min-w-0 flex-col gap-2 rounded-field">
        <Cover kind={item.kind} cover={item.cover} className="w-full" />
        <span className="line-clamp-2 text-sm font-medium wrap-anywhere">{item.title}</span>
        {item.status === "done" && item.rating !== null ? <Rating value={item.rating} /> : named && <span className="text-small -mt-1.5 text-ink-2">{MEDIA_KIND_NAMES[item.kind]}</span>}
      </Link>
    </li>
  );
}

function Hero({ item, today, onAnother, onDone }: { item: ShelfItem; today: string; onAnother?: () => void; onDone: () => void }) {
  const { ask } = useReading();
  const toast = useToast();
  const [working, setWorking] = useState(false);
  const words = MEDIA_WORDS[item.kind];
  const active = item.status === "in_progress";
  const label = active ? `${words.status.in_progress} now` : "Next up";

  function move(status: MediaStatus) {
    pressField();
    setWorking(true);
    startTransition(async () => {
      const result = await updateMedia(item.id, { status });
      setWorking(false);
      if (!result.ok) toast(result.error, { tone: "error" });
      else if (status === "done") onDone();
    });
  }

  return (
    <Card as="section" hero aria-label={label} className="flex flex-col gap-5 p-5 desk:p-7">
      <div className="flex gap-5">
        <Link href={mediaHref(item)} tabIndex={-1} aria-hidden><Cover large kind={item.kind} cover={item.cover} className="w-24 desk:w-32" /></Link>
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="eyebrow">{label}</h2>
          <Link href={mediaHref(item)} className="mt-1 flex min-h-11 flex-col justify-center rounded-field">
            <span className="text-title line-clamp-3 wrap-anywhere">{item.title}</span>
            <span className="mt-0.5 text-sm text-ink-2">{(item.kind === "book" ? [item.creator] : [MEDIA_KIND_NAMES[item.kind], item.creator, item.year]).filter(Boolean).join(" · ")}</span>
          </Link>
          {active && <Progress item={item} today={today} />}
        </div>
      </div>
      <div className="flex gap-2">
        {active && item.kind === "book" ? (
          <Button className="flex-1" onClick={() => ask({ book: item, date: today, entry: null, anyDay: true })}><Plus aria-hidden strokeWidth={2} className="size-4.5" />Add what you read</Button>
        ) : (
          <Button className="flex-1" working={working} onClick={() => move(active ? "done" : "in_progress")}>{working ? "Saving…" : active ? `Mark as ${words.status.done.toLowerCase()}` : words.start}</Button>
        )}
        {onAnother && <IconButton label="Another one" onClick={onAnother} icon={<Dices aria-hidden strokeWidth={1.8} className="size-5" />} />}
      </div>
    </Card>
  );
}

/** How far he is with a book, or since when he's been at anything else. */
function Progress({ item, today }: { item: ShelfItem; today: string }) {
  if (item.kind !== "book") return item.startedOn && <p className="text-small mt-auto pt-3 text-ink-2">{startedText(item.startedOn, today)}</p>;
  const days = dayCount(item.daysRead ?? 0);
  const last = !item.lastRead ? "nothing written yet" : item.lastRead === today ? "last one today" : `last one ${relativeDay(item.lastRead, today)}`;
  return (
    <p className="mt-auto pt-3">
      <span className="block text-lg font-medium wrap-anywhere">{item.position || days}</span>
      <span className="text-small text-ink-2">{[item.position && days, last].filter(Boolean).join(" · ")}</span>
    </p>
  );
}
