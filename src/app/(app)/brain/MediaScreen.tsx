"use client";

import { Dices, Layers, Library, Plus, SwatchBook, Tag } from "lucide-react";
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
import { Menu } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { useReading } from "@/components/Reading";
import { Section } from "@/components/Section";
import { SegmentedControl } from "@/components/SegmentedControl";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { useOpenKey } from "@/components/useSheetDialog";
import { anyOf, cardFronts, routeProgress, standingOf, watchNext, type CollectionStyle, type Route } from "@/lib/collections";
import { relativeDay } from "@/lib/dates";
import { collectionHref, dayCount, MEDIA_KIND_NAMES, MEDIA_KINDS, MEDIA_STATUS_LABELS, MEDIA_STATUSES, MEDIA_TABS, MEDIA_WORDS, mediaHref, placedHref, TAB_NAMES, tabOf, timeText, type MediaKind, type MediaStatus } from "@/lib/media";
import { tabPage } from "@/lib/page-design";
import { updateMedia } from "@/server/actions/media";
import type { getMediaView } from "@/server/queries";
import type { ShelfItem } from "@/server/services/books";
import { CollectionCard } from "./CollectionCard";
import { DesignedPage } from "./design/DesignedPage";
import { useDesign } from "./design/useDesign";
import { KindChips } from "./KindChips";
import { MediaSheet } from "./MediaSheet";
import { NewCollection } from "./NewCollection";
import { Cover, Rating, startedText } from "./parts";
import { FinishSheet } from "./Verdict";

/** Eight rows of covers on the phone, four on desktop. */
const SHOWN = 24;

/** A tab, or one of the two kinds inside Watch. */
type Shown = MediaKind | "watch";
const SHOWN_KINDS: readonly Shown[] = ["watch", ...MEDIA_KINDS];
const inTab = (kind: MediaKind, shown: Shown | null) => shown === null || kind === shown || (shown === "watch" && tabOf(kind) === "watch");
const WATCH_OPTIONS = [{ value: "watch", label: "All" }, { value: "film", label: "Films" }, { value: "show", label: "Shows" }] as const;

/** What a shelf is called and what can be added to it, by what is shown. */
const ONE: Record<Shown, string> = { watch: "film or show", film: "film", show: "show", book: "book", game: "game" };
const MANY: Record<Shown, string> = { watch: "films and shows", film: "films", show: "shows", book: "books", game: "games" };

/** What's shown is in the address, so coming back from a title's page finds it again. */
function useShelf() {
  const params = useSearchParams();
  const open = (changes: { kind?: Shown | null; theme?: number | null; status?: MediaStatus | null }) => {
    const next = new URLSearchParams(params ?? undefined);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) next.delete(key);
      else next.set(key, String(value));
    }
    window.history.replaceState(null, "", next.size > 0 ? `/brain/media?${next}` : "/brain/media");
  };
  return { shown: SHOWN_KINDS.find((kind) => kind === params?.get("kind")) ?? null, themeId: Number(params?.get("theme")) || null, asked: MEDIA_STATUSES.find((status) => status === params?.get("status")), open };
}

/** On a designed tab: what's under way first. */
const SHELVES = ["in_progress", "backlog", "done"] as const;
const countOf = (items: Parameters<typeof routeProgress>[0], route: Route) => {
  const { done, total } = routeProgress(items, route);
  return { done, total };
};

type Collection = Props["collections"][number];
type Props = Awaited<ReturnType<typeof getMediaView>>;
type Adding = "title" | CollectionStyle;

/** Media: what he's at or what's next big, then the shelves. A collection is one card on them, and its titles don't stand beside it. */
export function MediaScreen({ today, items, collections: all, waiting, newBackgrounds, designs, art }: Props) {
  const { ask } = useReading();
  const toast = useToast();
  const { shown, themeId, asked, open } = useShelf();
  const [adding, setAdding] = useState<Adding | null>(null);
  const [finishing, setFinishing] = useState<ShelfItem | null>(null);
  const [drawn, setDrawn] = useState<number | null>(null);
  const [allShown, setAllShown] = useState(false);
  const addKey = useOpenKey(adding !== null);
  const finishKey = useOpenKey(finishing !== null);

  const byId = new Map(items.map((item) => [item.id, item]));
  const placed = ({ places }: Collection) => places.flatMap((place) => ({ ...byId.get(place.id)!, ...place }));
  const inside = (item: Pick<ShelfItem, "kind">) => inTab(item.kind, shown);
  const here = items.filter(inside);
  // A theme with nothing on this tab has no chip here. An empty one shows on the first tab, or he'd never find it.
  const reaches = (one: Collection) => placed(one).some(inside) || (one.places.length === 0 && shown === null);
  const themes = all.filter((one) => one.style === "theme" && reaches(one));
  const theme = themes.find(({ id }) => id === themeId);
  const collections = theme ? [] : all.filter((one) => one.style === "collection" && reaches(one)).map((one) => ({ ...one, items: placed(one) }));

  const inTheme = new Set(theme?.places.map(({ id }) => id));
  const inCollection = new Set(all.flatMap(({ style, places }) => (style === "collection" ? places.map(({ id }) => id) : [])));
  const filtered = theme ? here.filter(({ id }) => inTheme.has(id)) : here;
  const loose = theme ? filtered : here.filter(({ id }) => !inCollection.has(id));
  const on = (status: MediaStatus) => loose.filter((item) => item.status === status);
  const cardsOn = (status: MediaStatus) => collections.filter((one) => standingOf(one.items) === status);
  const countOn = (status: MediaStatus) => on(status).length + cardsOn(status).length;

  const backlog = on("backlog");
  const leading = collections.find(({ pinned }) => pinned) ?? collections.filter(({ openedAt }) => openedAt !== null).sort((a, b) => b.openedAt! - a.openedAt!).at(0);
  const next = leading && watchNext(leading.items, leading.route, today)?.item;
  const active = filtered.filter((item) => item.status === "in_progress").at(0);
  const another = backlog.find((item) => item.id === drawn);
  const hero = active ?? another ?? (next && inside(next) ? next : backlog.at(0));
  const from = hero !== undefined && hero === next ? leading : undefined;
  const canDraw = !active && backlog.some((item) => item !== hero);
  const drawAnother = () => canDraw && setDrawn(anyOf(backlog.filter((item) => item !== hero)).id);

  // A collection he has begun is what he comes for, so its shelf is the one that's open.
  const status = asked ?? (cardsOn("in_progress").length > 0 ? "in_progress" : MEDIA_STATUSES.find((one) => countOn(one) > 0)) ?? "backlog";
  const shelf = on(status);
  const cards = cardsOn(status);
  const labels = shown ? MEDIA_WORDS[shown === "watch" ? "film" : shown].status : MEDIA_STATUS_LABELS;
  const toWrite = !theme && (shown === null || shown === "book") ? waiting : [];
  const others = backlog.filter((item) => item !== hero).slice(0, 3);
  const beside = toWrite.length > 0 || others.length > 0;
  const empty = here.length === 0 && collections.length === 0;
  const addLabel = shown ? `Add a ${ONE[shown]}` : "Add something";
  const tab = shown && tabOf(shown === "watch" ? "film" : shown);

  // A tab as it is, without a filter, is the page that can be designed.
  const wholeTab = MEDIA_TABS.find((one) => one === shown);
  const own = useDesign({ tab: wholeTab ?? "watch" }, TAB_NAMES[wholeTab ?? "watch"], designs[wholeTab ?? "watch"]);

  function save(patch: { status?: MediaStatus; rating?: number | null }, item: ShelfItem, then?: () => void) {
    if (patch.status) pressField();
    startTransition(async () => {
      const result = await updateMedia(item.id, patch).catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Try again." }));
      if (!result.ok) toast(result.error, { tone: "error" });
      else then?.();
    });
  }

  function choose(changes: Parameters<typeof open>[0]) {
    setDrawn(null);
    setAllShown(false);
    open({ status: null, ...changes });
  }

  const adds = [{ label: addLabel, icon: Plus, onSelect: () => setAdding("title") }, { label: "New collection", icon: Layers, onSelect: () => setAdding("collection") }, { label: "New theme", icon: Tag, onSelect: () => setAdding("theme") }];
  const sheets = (
    <>
      <MediaSheet key={`add-${addKey}`} open={adding === "title"} kind={shown === null || shown === "watch" ? "film" : shown} onClose={() => setAdding(null)} />
      {(["collection", "theme"] as const).map((style) => <NewCollection key={`${style}-${addKey}`} open={adding === style} style={style} items={items} onClose={() => setAdding(null)} />)}
      {finishing && <FinishSheet key={`finish-${finishKey}`} open item={finishing} onClose={() => setFinishing(null)} />}
      {own.sheets}
    </>
  );

  if (wholeTab && own.shown && !theme && !asked && !empty) {
    const inHere = new Set(here.map(({ id }) => id));
    const page = tabPage({
      tab: wholeTab, name: TAB_NAMES[wholeTab], today, art,
      shelves: SHELVES.map((one) => ({ name: labels[one], items: on(one) })),
      all: here,
      hero: hero && { item: hero, label: heroLabel(hero, from), oneTap: isOneTap(hero, from), another: canDraw },
      collections: collections.map(({ id, name, route, items: own }) => ({ id, name, ...countOf(own, route), fronts: cardFronts(own, route, today).map((one) => one.id).filter((one) => inHere.has(one)) })),
      write: toWrite.map((prompt) => ({ title: relativeDay(prompt.date, today), line: `${prompt.book.title} · ${prompt.from}` })),
    });
    const find = (id: number) => byId.get(id)!;
    return (
      <>
        <DesignedPage
          name={TAB_NAMES[wholeTab]}
          back={{ href: "/brain/media", label: "Media" }}
          menu={[adds[0], { label: "Show the shelves", icon: Library, onSelect: () => open({ status }) }, ...own.items]}
          design={own.shown}
          page={page}
          onBroken={own.onBroken}
          act={{
            move: (id, to) => {
              const item = find(id);
              if (item.kind === "book" && item.status === "in_progress" && to === "in_progress") ask({ book: item, date: today, entry: null, anyDay: true });
              else save({ status: to }, item, () => to === "done" && setFinishing(item));
            },
            stars: (id, rating) => save({ rating }, find(id)),
            route: () => {},
            pick: drawAnother,
            write: (index) => ask(toWrite[index]),
            hrefOf: (id) => (from && id === hero?.id ? placedHref(find(id), from.id) : mediaHref(find(id))),
          }}
        />
        {sheets}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Media"
        back={{ href: "/brain", label: "Brain" }}
        backOnPhoneOnly
        eyebrow="Brain"
        beside={tab === "watch" && !empty && <SegmentedControl name="media-watch" legend="Films or shows" hideLegend small options={[...WATCH_OPTIONS]} value={shown as (typeof WATCH_OPTIONS)[number]["value"]} onChange={(kind) => choose({ kind })} />}
        actions={
          <>
            <Menu label="Add" icon={<Plus aria-hidden strokeWidth={2} className="size-5" />} items={adds} />
            {wholeTab && !empty && <Menu label="More actions" items={own.items} />}
          </>
        }
      />
      <div className="flex flex-col gap-3">
        <KindChips kind={tab} onChoose={(kind) => choose({ kind, theme: null })} />
        {!empty && (
          <div role="group" aria-label="Themes" className="scroll-quiet -ml-6 -mr-4 flex gap-1.5 overflow-x-auto py-0.5 pl-6 pr-4 desk:mx-0 desk:gap-2 desk:px-0">
            {themes.map(({ id, name }) => <Chip key={id} selected={id === theme?.id} onClick={() => choose({ theme: id === theme?.id ? null : id })}>{name}</Chip>)}
            <Chip selected={false} onClick={() => setAdding("theme")}><Plus aria-hidden strokeWidth={2} className="size-4" /><span className={themes.length > 0 ? "sr-only" : ""}>New theme</span></Chip>
          </div>
        )}
      </div>
      {wholeTab && own.notice}
      {empty && (
        <EmptyState
          ring
          icon={shown && shown !== "watch" ? MEDIA_ICONS[shown] : Layers}
          title={shown ? `No ${MANY[shown]} yet` : "Nothing here yet"}
          message={shown === "book" ? "Link one to a reading habit, and each tick asks what you read." : shown ? undefined : "Films, shows, books and games: what’s next, and what you made of the rest."}
        >
          <Button onClick={() => setAdding("title")}><Plus aria-hidden strokeWidth={2} className="size-4.5" />{addLabel}</Button>
        </EmptyState>
      )}
      {(hero || toWrite.length > 0) && (
        <div className={`flex flex-col gap-6 ${hero && beside ? "desk:grid desk:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] desk:items-start" : ""}`}>
          {hero && <Hero key={hero.id} item={hero} from={from} today={today} onAnother={canDraw ? drawAnother : undefined} onDone={() => setFinishing(hero)} />}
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
      {newBackgrounds > 0 && (
        <ListGroup label="From Claude">
          <ListRow href="/brain/media/backgrounds" leading={<SwatchBook aria-hidden strokeWidth={1.8} className="size-5 text-ink-2" />} title={<><span className="mono">{newBackgrounds}</span> new {newBackgrounds === 1 ? "background" : "backgrounds"}</>} subtitle="Added by Claude. Keep them, or try again" />
        </ListGroup>
      )}
      {!empty && (
        <Section label="Shelves" title={theme ? theme.name : shown ? `Your ${MANY[shown]}` : "Your shelves"} aside={theme && <Link href={collectionHref(theme.id)} className="-my-3 flex min-h-11 items-center rounded-lg font-medium text-accent hover:underline">Open the theme</Link>}>
          <SegmentedControl
            name="media-status"
            legend="Shelf"
            hideLegend
            className="desk:max-w-md"
            options={MEDIA_STATUSES.map((value) => ({ value, label: <span>{labels[value]} <span className="mono text-ink-2">{countOn(value)}</span></span> }))}
            value={status}
            onChange={(value) => {
              setAllShown(false);
              open({ status: value });
            }}
          />
          {shelf.length + cards.length === 0 ? (
            <p className="px-1 py-6 text-center text-sm text-ink-2">Nothing here.</p>
          ) : (
            <ul aria-label={labels[status]} className="mt-2.5 grid grid-cols-3 gap-x-3 gap-y-5 desk:grid-cols-6 desk:gap-x-5">
              {cards.map((one) => <CollectionCard key={`collection-${one.id}`} {...one} today={today} />)}
              {(allShown ? shelf : shelf.slice(0, SHOWN)).map((item) => (
                <Tile key={item.id} item={item} named={!shown || shown === "watch"} />
              ))}
            </ul>
          )}
          {!allShown && shelf.length > SHOWN && <Button variant="ghost" size="small" onClick={() => setAllShown(true)} className="self-start">Show all <span className="mono">{shelf.length + cards.length}</span></Button>}
        </Section>
      )}
      {sheets}
    </div>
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

type HeroProps = { item: ShelfItem & { note?: string }; /** The collection it's next in. */ from?: Pick<Collection, "id" | "name">; today: string; onAnother?: () => void; onDone: () => void };

const heroLabel = ({ kind, status }: ShelfItem, from: HeroProps["from"]) => (status === "in_progress" ? `${MEDIA_WORDS[kind].status.in_progress} now` : from ? `Next in ${from.name}` : "Next up");
/** A film in a collection goes from the backlog to watched in one tap. Anything else is started first. */
const isOneTap = ({ kind, status }: ShelfItem, from: HeroProps["from"]) => status === "in_progress" || (from !== undefined && kind === "film");

function Hero({ item, from, today, onAnother, onDone }: HeroProps) {
  const { ask } = useReading();
  const toast = useToast();
  const [working, setWorking] = useState(false);
  const words = MEDIA_WORDS[item.kind];
  const active = item.status === "in_progress";
  const label = heroLabel(item, from);
  const href = from ? placedHref(item, from.id) : mediaHref(item);
  const oneTap = isOneTap(item, from);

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
        <Link href={href} tabIndex={-1} aria-hidden><Cover large kind={item.kind} cover={item.cover} className="w-24 desk:w-32" /></Link>
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="eyebrow">{label}</h2>
          <Link href={href} className="mt-1 flex min-h-11 flex-col justify-center rounded-field">
            <span className="text-title line-clamp-3 wrap-anywhere">{item.title}</span>
            <span className="mt-0.5 text-sm text-ink-2">{(item.kind === "book" ? [item.creator] : [MEDIA_KIND_NAMES[item.kind], item.minutes && timeText(item.minutes), !from && item.creator, item.year]).filter(Boolean).join(" · ")}</span>
          </Link>
          {from && item.note && <p className="mt-2 line-clamp-3 text-sm wrap-anywhere">{item.note}</p>}
          {active && <Progress item={item} today={today} />}
        </div>
      </div>
      <div className="flex gap-2">
        {active && item.kind === "book" ? (
          <Button className="flex-1" onClick={() => ask({ book: item, date: today, entry: null, anyDay: true })}><Plus aria-hidden strokeWidth={2} className="size-4.5" />Add what you read</Button>
        ) : (
          <Button className="flex-1" working={working} onClick={() => move(oneTap ? "done" : "in_progress")}>{working ? "Saving…" : active ? `Mark as ${words.status.done.toLowerCase()}` : oneTap ? words.status.done : words.start}</Button>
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
