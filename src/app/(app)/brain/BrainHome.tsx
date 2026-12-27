"use client";

import { Plus, Search, SprayCan, UserRound, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { BRAIN_ICONS } from "@/components/brain-icons";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { fieldClass } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { MEDIA_ICONS } from "@/components/media-icons";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { findPages } from "@/components/shell/pages";
import { MEDIA_PLACES } from "@/components/shell/places";
import { useOpenKey } from "@/components/useSheetDialog";
import { BRAIN_WORDS } from "@/lib/brain";
import { shortDate } from "@/lib/dates";
import { MEDIA_KIND_NAMES, mediaHref } from "@/lib/media";
import { perfumeHref } from "@/lib/perfumes";
import { personHref } from "@/lib/people";
import { searchAll } from "@/server/actions/search";
import type { getBrainView } from "@/server/queries";
import type { SearchResults } from "@/server/services/search";
import { LessonCard, NoteRow, ToLookAt } from "./Notes";
import { NoteSheet } from "./NoteSheet";
import { PersonTile } from "./people/parts";

const TYPING_PAUSE_MS = 120;

/** Brain's first page: ask for anything, one lesson worth remembering, then the shelves. */
export function BrainHome({ lesson, waiting, counts, categories }: Awaited<ReturnType<typeof getBrainView>>) {
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const key = useOpenKey(adding);
  const found = useFindAnything(query);
  const shelves: { href: string; label: string; count: number; Icon: LucideIcon }[] = [
    { href: "/brain/people", label: "People", count: counts.people, Icon: UserRound },
    ...(["lesson", "idea", "memory"] as const).map((kind) => ({ href: `/brain/${BRAIN_WORDS[kind].shelf}`, label: BRAIN_WORDS[kind].many, count: counts[kind], Icon: BRAIN_ICONS[kind] })),
  ];

  return (
    <div className="flex flex-col gap-6 desk:gap-8">
      <PageHeader
        title="What are you trying to remember?"
        eyebrow="Brain"
        actions={<IconButton label="Add to Brain" onClick={() => setAdding(true)} icon={<Plus aria-hidden strokeWidth={2} className="size-5" />} />}
        desktopActions={<Button variant="quiet" size="small" onClick={() => setAdding(true)}><Plus aria-hidden strokeWidth={2} className="size-4.5" />Add to Brain</Button>}
      />
      <div role="search" className="relative">
        <Search aria-hidden strokeWidth={1.8} className="pointer-events-none absolute left-5 top-1/2 z-1 size-5 -translate-y-1/2 text-ink-2" />
        <input
          type="search"
          aria-label="Find in Brain"
          autoComplete="off"
          enterKeyHint="search"
          maxLength={200}
          placeholder="That guy who trades gold…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className={`${fieldClass} min-h-16! appearance-none rounded-row! pl-13! text-lg! [&::-webkit-search-cancel-button]:hidden`}
        />
      </div>
      {query.trim() !== "" ? (
        <div aria-live="polite" className="flex flex-col gap-6">{found && <Found query={query} results={found} onClear={() => setQuery("")} />}</div>
      ) : (
        <>
          {(lesson || waiting.length > 0) && (
            <div className={`flex flex-col gap-6 ${lesson && waiting.length > 0 ? "desk:grid desk:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] desk:items-start" : ""}`}>
              {lesson && <LessonCard lesson={lesson} />}
              <ToLookAt waiting={waiting} />
            </div>
          )}
          <nav aria-label="Shelves" className="grid grid-cols-2 gap-3 desk:grid-cols-4 desk:gap-4">
            {shelves.map(({ href, label, count, Icon }) => (
              <Link key={href} href={href} className="row pressable flex flex-col gap-6 rounded-row p-4 desk:gap-9 desk:p-5">
                <Icon aria-hidden strokeWidth={1.8} className="size-5.5" />
                <span className="flex flex-1 items-end justify-between gap-2">
                  <span className="text-control font-medium">{label}</span>
                  <span className="mono text-[1.375rem] font-medium leading-6">{count}</span>
                </span>
              </Link>
            ))}
          </nav>
          <Section label="Media" aside={<Link href="/brain/media" className="-my-3 flex min-h-11 items-center rounded-lg font-medium text-accent hover:underline">All of it</Link>}>
            <nav aria-label="Kinds of media" className="row grid grid-cols-5 rounded-row p-1.5 desk:p-2">
              {MEDIA_PLACES.map(({ kind, href, label, Icon }) => (
                <Link key={kind} href={href} className="pressable flex min-h-18 flex-col items-center justify-center gap-1.5 rounded-field text-xs font-medium hover:bg-fill desk:min-h-14 desk:flex-row desk:gap-3 desk:text-control">
                  <Icon aria-hidden strokeWidth={1.8} className="size-5.5 shrink-0" />
                  {label}
                  <span className="mono text-ink-2 max-desk:sr-only">{counts.media[kind]}</span>
                </Link>
              ))}
            </nav>
          </Section>
        </>
      )}
      <NoteSheet key={key} open={adding} onClose={() => setAdding(false)} kind="idea" categories={categories} />
    </div>
  );
}

/** What fits the question. The last answer stays until the next one is there. */
function useFindAnything(query: string): SearchResults | null {
  const [found, setFound] = useState<SearchResults | null>(null);
  const text = query.trim();
  useEffect(() => {
    if (text === "") return;
    let stale = false;
    const timer = setTimeout(async () => {
      const results = await searchAll(text).catch(() => null);
      if (!stale && results) setFound(results);
    }, TYPING_PAUSE_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [text]);
  return text === "" ? null : found;
}

function Found({ query, results: { people, brain, books, media, perfumes, reading }, onClear }: { query: string; results: SearchResults; onClear: () => void }) {
  const pages = findPages(query).filter(({ href }) => href.startsWith("/brain/"));
  if (pages.length + people.length + brain.length + books.length + media.length + perfumes.length + reading.length === 0) {
    return <EmptyState icon={Search} title="Nothing matches"><Button variant="quiet" onClick={onClear}>Clear</Button></EmptyState>;
  }
  const tile = (Icon: LucideIcon) => <span className="grid size-10 place-items-center rounded-field bg-row text-ink-2"><Icon aria-hidden strokeWidth={1.8} className="size-5" /></span>;
  return (
    <div className="flex flex-col gap-6 desk:grid desk:grid-cols-2 desk:items-start">
      {pages.length > 0 && (
        <Section label="Pages">
          <ListGroup label="Pages">{pages.map(({ href, label, within, Icon }) => <ListRow key={href} href={href} leading={tile(Icon)} title={label} subtitle={within} />)}</ListGroup>
        </Section>
      )}
      {people.length > 0 && (
        <Section label="People">
          <ListGroup label="People">{people.map(({ id, name, detail }) => <ListRow key={id} href={personHref(id)} chevron={false} leading={<PersonTile name={name} />} title={name} subtitle={detail || undefined} />)}</ListGroup>
        </Section>
      )}
      {brain.length > 0 && (
        <Section label="Lessons, ideas and memories">
          <ListGroup label="Lessons, ideas and memories">{brain.map((item) => <NoteRow key={item.id} item={item} named />)}</ListGroup>
        </Section>
      )}
      {books.length + media.length + perfumes.length + reading.length > 0 && (
        <Section label="Media">
          <ListGroup label="Media">
            {books.map(({ id, title, creator }) => <ListRow key={`book-${id}`} href={mediaHref({ id, kind: "book" })} chevron={false} leading={tile(MEDIA_ICONS.book)} title={title} subtitle={creator || undefined} />)}
            {media.map((item) => <ListRow key={item.id} href={mediaHref(item)} chevron={false} leading={tile(MEDIA_ICONS[item.kind])} title={item.title} subtitle={[MEDIA_KIND_NAMES[item.kind], item.creator].filter(Boolean).join(" · ")} />)}
            {perfumes.map(({ id, title, house }) => <ListRow key={`perfume-${id}`} href={perfumeHref(id)} chevron={false} leading={tile(SprayCan)} title={title} subtitle={house || undefined} />)}
            {reading.map((entry) => <ListRow key={`reading-${entry.id}`} href={mediaHref({ id: entry.bookId, kind: "book" })} chevron={false} leading={tile(MEDIA_ICONS.book)} title={<span className="line-clamp-2">{entry.text}</span>} subtitle={`${entry.bookTitle} · ${shortDate(entry.date)}`} />)}
          </ListGroup>
        </Section>
      )}
    </div>
  );
}
