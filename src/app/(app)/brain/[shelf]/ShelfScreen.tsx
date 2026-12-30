"use client";

import { ChevronDown, ChevronRight, Plus, SlidersHorizontal } from "lucide-react";
import { useParams, useSearchParams } from "next/navigation";
import { startTransition, useOptimistic, useState, type ReactNode } from "react";
import { BRAIN_ICONS } from "@/components/brain-icons";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { ListGroup } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { useOpenKey } from "@/components/useSheetDialog";
import { ToneSquare } from "@/components/TonePicker";
import { Chip } from "@/components/Chip";
import { useToast } from "@/components/Toast";
import { BRAIN_WORDS, IDEA_SORT_LABELS, IDEA_SORTS, type BrainKind, type IdeaSort } from "@/lib/brain";
import { updateSettings } from "@/server/actions/settings";
import type { getShelfView } from "@/server/queries";
import { NoteRow, ToLookAt } from "../Notes";
import type { BrainRow } from "@/server/services/brain";
import type { CategoryView } from "@/server/services/idea-categories";
import { CategorySheet } from "../CategorySheet";
import { NoteSheet } from "../NoteSheet";

const EMPTY: Record<BrainKind, string> = {
  lesson: "What a trade, a review or a bad day taught you. One comes back on Today every so often.",
  idea: "Anything worth a second look. Claude can take one a step further.",
  memory: "Things you don’t want to forget.",
};

/** Ideas, lessons or memories, the latest first. On desktop the one that is open stands beside the list. */
export function ShelfScreen({ kind, items, waiting, categories, sort, children }: Awaited<ReturnType<typeof getShelfView>> & { children: ReactNode }) {
  const openId = Number(useParams<{ id?: string }>()?.id) || null;
  const asked = useSearchParams()?.get("category") ?? null;
  const [adding, setAdding] = useState(false);
  const key = useOpenKey(adding);
  const { many, add } = BRAIN_WORDS[kind];
  const none = items.length === 0 && waiting.length === 0;

  return (
    <div className="desk:grid desk:grid-cols-[22.5rem_minmax(0,1fr)] desk:items-start desk:gap-8">
      <div className={`flex flex-col gap-6 desk:sticky desk:top-8 desk:max-h-[calc(100dvh-4rem)] desk:gap-5 ${openId !== null ? "max-desk:hidden" : ""} ${none ? "desk:col-span-2" : ""}`}>
        <PageHeader
          title={many}
          back={{ href: "/brain", label: "Brain" }}
          backOnPhoneOnly
          eyebrow="Brain"
          actions={!none && <IconButton variant="primary" label={add} onClick={() => setAdding(true)} icon={<Plus aria-hidden strokeWidth={2} className="size-5" />} />}
        />
        {none ? (
          <EmptyState ring icon={BRAIN_ICONS[kind]} title={`No ${many.toLowerCase()} yet`} message={EMPTY[kind]}>
            <Button onClick={() => setAdding(true)}><Plus aria-hidden strokeWidth={2} className="size-4.5" />{add}</Button>
          </EmptyState>
        ) : (
          <div className="scroll-quiet flex min-h-0 flex-col gap-6 *:shrink-0 desk:-m-1 desk:overflow-y-auto desk:p-1">
            <ToLookAt waiting={waiting} />
            {items.length > 0 && kind === "idea" && <Ideas items={items} categories={categories} sort={sort} openId={openId} />}
            {items.length > 0 && kind !== "idea" && (
              <Section label="All" title={`All ${many.toLowerCase()}`} aside={<span className="mono">{items.length}</span>}>
                <ListGroup label={many}>{items.map((item) => <NoteRow key={item.id} item={item} selected={item.id === openId} />)}</ListGroup>
              </Section>
            )}
          </div>
        )}
      </div>
      <div className="min-w-0">{children}</div>
      <NoteSheet key={key} open={adding} onClose={() => setAdding(false)} kind={kind} categories={kind === "idea" ? categories : undefined} categoryId={chosenIn(categories, asked)} />
    </div>
  );
}

const WITHOUT = "none";
/** The category in the address, while it's still there. */
const chosenIn = (categories: CategoryView[], asked: string | null): number | null => categories.find((one) => String(one.id) === asked)?.id ?? null;

function sorted(items: BrainRow[], sort: IdeaSort): BrainRow[] {
  // They come newest first.
  if (sort === "oldest") return items.toReversed();
  return sort === "az" ? items.toSorted((a, b) => a.text.localeCompare(b.text, "en-IE", { sensitivity: "base" })) : items;
}

/** The ideas, narrowed to one category by the chips and in the order he picked. The done ones are folded away at the foot. */
function Ideas({ items: all, categories, sort: saved, openId }: { items: BrainRow[]; categories: CategoryView[]; sort: IdeaSort; openId: number | null }) {
  const toast = useToast();
  const asked = useSearchParams()?.get("category") ?? null;
  const [sort, showSort] = useOptimistic(saved);
  const [editing, setEditing] = useState(false);
  const editKey = useOpenKey(editing);
  const items = all.filter((item) => !item.done);
  // The one that is open is never hidden.
  const [showDone, setShowDone] = useState(() => all.some((item) => item.done && item.id === openId));
  const chosen = chosenIn(categories, asked);
  const without = items.filter((item) => item.category === null);
  const none = asked === WITHOUT && categories.length > 0 && without.length > 0;
  const inPlace = (some: BrainRow[]) => sorted(some.filter((item) => (none ? item.category === null : chosen === null || item.category?.id === chosen)), sort);
  const shown = inPlace(items);
  const done = inPlace(all.filter((item) => item.done));
  const keep = none || chosen !== null ? `?category=${asked}` : "";
  const row = (item: BrainRow) => <NoteRow key={item.id} item={item} selected={item.id === openId} keep={keep} />;
  const here = (category: number | typeof WITHOUT | null) => (category === null ? "/brain/ideas" : `/brain/ideas?category=${category}`);
  const groups = [...categories.map((one) => ({ key: String(one.id), name: one.name, category: one as CategoryView | null, items: shown.filter((item) => item.category?.id === one.id) })), { key: WITHOUT, name: "No category", category: null, items: shown.filter((item) => item.category === null) }].filter((group) => group.items.length > 0);

  function pickSort(next: IdeaSort) {
    startTransition(async () => {
      showSort(next);
      const result = await updateSettings({ ideaSort: next });
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  return (
    <>
      {categories.length > 0 && (
        <div role="group" aria-label="Categories" className="flex flex-wrap gap-2">
          <Chip selected={chosen === null && !none} href={here(null)}>All <span className="mono text-xs">{items.length}</span></Chip>
          {categories.map((one) => (
            <Chip key={one.id} selected={one.id === chosen} href={here(one.id)} className="max-w-full">
              <ToneSquare tone={one.tone} /><span className="truncate">{one.name}</span> <span className="mono text-xs">{items.filter((item) => item.category?.id === one.id).length}</span>
            </Chip>
          ))}
          {without.length > 0 && <Chip selected={none} href={here(WITHOUT)}>No category <span className="mono text-xs">{without.length}</span></Chip>}
        </div>
      )}
      <div className="-my-2 flex flex-wrap items-center justify-between gap-2">
        <div className="on-field relative">
          <select aria-label="Sort ideas" value={sort} onChange={(event) => pickSort(event.target.value as IdeaSort)} className="min-h-11 appearance-none rounded-field bg-transparent pr-7 text-base font-medium text-ink-2">
            {IDEA_SORTS.filter((one) => one !== "category" || categories.length > 0 || sort === "category").map((one) => <option key={one} value={one}>{IDEA_SORT_LABELS[one]}</option>)}
          </select>
          <ChevronDown aria-hidden strokeWidth={1.8} className="pointer-events-none absolute top-1/2 right-1 size-4.5 -translate-y-1/2 text-ink-2" />
        </div>
        <Button variant="ghost" size="small" onClick={() => setEditing(true)} className="on-field -mr-3">
          {categories.length === 0 ? <><Plus aria-hidden strokeWidth={2} className="size-4.5" />Add a category</> : <><SlidersHorizontal aria-hidden strokeWidth={1.8} className="size-4.5" />Edit categories</>}
        </Button>
      </div>
      {sort === "category" && chosen === null && !none ? (
        groups.map((group) => (
          <Section key={group.key} label={group.name} title={<span className="flex items-center gap-2">{group.category && <ToneSquare tone={group.category.tone} />}{group.name}</span>} aside={<span className="mono">{group.items.length}</span>}>
            <ListGroup label={group.name}>{group.items.map(row)}</ListGroup>
          </Section>
        ))
      ) : shown.length > 0 ? (
        <ListGroup label="Ideas">{shown.map(row)}</ListGroup>
      ) : (
        <p className="glass rounded-panel p-5 text-sm text-ink-2">{done.length > 0 ? "All done in here" : "No ideas in here yet"}</p>
      )}
      {done.length > 0 && (
        <section aria-labelledby="done-ideas">
          <h2 id="done-ideas" className="on-field">
            <button type="button" aria-expanded={showDone} onClick={() => setShowDone(!showDone)} className="eyebrow flex min-h-11 items-center gap-2.5 rounded-field text-ink-2! hover:text-ink!">
              <ChevronRight aria-hidden strokeWidth={2} className={`size-4 text-ink transition-transform duration-base ease-standard ${showDone ? "rotate-90" : ""}`} />
              Done <span className="mono">{done.length}</span>
            </button>
          </h2>
          {showDone && <ListGroup label="Done ideas">{done.map(row)}</ListGroup>}
        </section>
      )}
      <CategorySheet key={editKey} open={editing} onClose={() => setEditing(false)} categories={categories} adding={categories.length === 0} />
    </>
  );
}
