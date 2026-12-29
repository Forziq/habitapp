"use client";

import { Check, Dices, Layers, ListOrdered, Pencil, Pin, PinOff, Plus, Tag, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useEffect, useOptimistic, useState } from "react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { Menu, type MenuItem } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { useOpenKey } from "@/components/useSheetDialog";
import { anyOf, isOut, moveEntry, onRoute, outText, watchNext, type Route } from "@/lib/collections";
import { placedHref, type MediaStatus } from "@/lib/media";
import { collectionPage } from "@/lib/page-design";
import { deleteCollection, moveTitle, openCollection, restoreCollection, takeOut, updateCollection } from "@/server/actions/collections";
import { updateMedia } from "@/server/actions/media";
import type { ActionResult } from "@/server/actions/result";
import type { getCollectionView } from "@/server/queries";
import type { CollectionItem, PlacedTitle } from "@/server/services/collections";
import { DesignedPage } from "../../design/DesignedPage";
import { useDesign } from "../../design/useDesign";
import { MediaSheet } from "../../MediaSheet";
import { FinishSheet } from "../../Verdict";
import { useDetailsComing, WhichOne } from "../../WhichOne";
import { AddTitles } from "./AddTitles";
import { DetailsSheet } from "./DetailsSheet";
import { EditTitles } from "./EditTitles";
import { HowFar } from "./HowFar";
import { Posters } from "./Posters";
import { WatchNext } from "./WatchNext";

type Change = { id: number; status: MediaStatus } | { id: number; to: number } | { id: number; out: true };
type Asking = "titles" | "new" | "details" | "delete";

function apply(items: CollectionItem[], change: Change): CollectionItem[] {
  if ("to" in change) return moveEntry(items, change.id, change.to);
  if ("out" in change) return items.filter(({ id }) => id !== change.id);
  return items.map((item) => (item.id === change.id ? { ...item, status: change.status } : item));
}

/** One collection: what's next, how far he is, and every poster in its order. A theme has no order, so it picks one for him. */
export function CollectionScreen({ today, collection, others, design, art }: NonNullable<Awaited<ReturnType<typeof getCollectionView>>>) {
  const router = useRouter();
  const toast = useToast();
  const { id, name, style, line, pinned } = collection;
  const [items, change] = useOptimistic(collection.items, apply);
  const [route, showRoute] = useOptimistic(collection.route);
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [finishing, setFinishing] = useState<PlacedTitle | null>(null);
  const [drawn, setDrawn] = useState<number | null>(null);
  const askKey = useOpenKey(asking !== null);
  const finishKey = useOpenKey(finishing !== null);
  const ordered = style === "collection";
  const own = useDesign({ collectionId: id }, name, design);

  useEffect(() => void openCollection(id), [id]);
  useDetailsComing(items.some(({ detailsState }) => detailsState === "waiting"));

  const shown = ordered && route === "short" ? items.filter((item) => onRoute(item, "short")) : items;
  const next = ordered ? watchNext(items, route, today) : null;
  const upcoming = ordered && !next ? items.find((item) => onRoute(item, route) && item.status !== "done" && !isOut(item, today)) : undefined;
  const unseen = items.filter((item) => item.status !== "done" && isOut(item, today));
  const draw = unseen.find((item) => item.id === drawn);

  const save = (show: () => void, act: () => Promise<ActionResult>, then?: () => void) =>
    startTransition(async () => {
      show();
      const result = await act().catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Try again." }));
      if (result.ok) then?.();
      else toast(result.error, { tone: "error" });
    });

  function move(item: PlacedTitle, status: MediaStatus, thenStars = false) {
    pressField();
    save(() => change({ id: item.id, status }), () => updateMedia(item.id, { status }), () => thenStars && status === "done" && setFinishing(item));
  }

  const changeRoute = (to: Route) => save(() => showRoute(to), () => updateCollection(id, { route: to }));

  function pickOne() {
    const left = unseen.filter((item) => item.id !== drawn);
    setDrawn(anyOf(left.length > 0 ? left : unseen).id);
  }

  const remove = (item: PlacedTitle) =>
    save(
      () => change({ id: item.id, out: true }),
      () => takeOut(id, item.id),
      () => toast(`${item.title} taken out`, { action: { label: "Undo", onClick: () => save(() => {}, () => takeOut(id, item.id, true)) } }),
    );

  function removeAll() {
    setAsking(null);
    save(() => {}, () => deleteCollection(id), () => {
      router.push("/brain/media");
      toast(`${name} deleted`, { action: { label: "Undo", onClick: () => save(() => {}, () => restoreCollection(id)) } });
    });
  }

  const back = { href: ordered ? "/brain/media" : `/brain/media?theme=${id}`, label: "Media" };
  const menu: MenuItem[] = [
    { label: `Edit the ${style}`, icon: Pencil, onSelect: () => setAsking("details") },
    ...(ordered ? [{ label: pinned ? "Take off the top of Media" : "Keep at the top of Media", icon: pinned ? PinOff : Pin, onSelect: () => save(() => {}, () => updateCollection(id, { pinned: !pinned }), () => toast(pinned ? `${name} isn’t at the top any more` : `${name} is at the top of Media`)) }] : []),
    ...(items.length > 0 ? own.items : []),
    { label: "Delete", icon: Trash2, tone: "danger", onSelect: () => setAsking("delete") },
  ];
  const sheets = (
    <>
      <AddTitles key={`titles-${askKey}`} open={asking === "titles"} collectionId={id} others={others} onNew={() => setAsking("new")} onClose={() => setAsking(null)} />
      <MediaSheet key={`new-${askKey}`} open={asking === "new"} kind="film" into={id} onClose={() => setAsking(null)} />
      <DetailsSheet key={`details-${askKey}`} open={asking === "details"} collection={collection} onClose={() => setAsking(null)} />
      <ConfirmSheet open={asking === "delete"} title={`Delete ${name}?`} message={items.length > 0 ? "Its titles stay in Media." : "There is nothing in it."} confirmLabel={`Delete the ${style}`} onConfirm={removeAll} onCancel={() => setAsking(null)} />
      {finishing && <FinishSheet key={`finish-${finishKey}`} open item={finishing} onClose={() => setFinishing(null)} />}
      {own.sheets}
    </>
  );

  if (own.shown && !editing && items.length > 0) {
    const page = collectionPage({ collection, items, route, next, upcoming, picked: draw, unseen: unseen.length, art, today });
    const find = (mediaId: number) => items.find((item) => item.id === mediaId)!;
    return (
      <>
        <DesignedPage
          name={name}
          back={back}
          menu={[{ label: "Edit the titles", icon: ListOrdered, onSelect: () => setEditing(true) }, ...menu]}
          design={own.shown}
          page={page}
          onBroken={own.onBroken}
          act={{
            move: (mediaId, status) => move(find(mediaId), status, mediaId === page.next?.id),
            stars: (mediaId, rating) => save(() => {}, () => updateMedia(mediaId, { rating })),
            route: changeRoute,
            pick: () => unseen.length > 0 && pickOne(),
            write: () => {},
            hrefOf: (mediaId) => placedHref(find(mediaId), id),
          }}
        />
        {sheets}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={name}
        back={back}
        subtitle={line || (style === "theme" && collection.genre ? `Fills itself with ${collection.genre.toLowerCase()}` : undefined)}
        actions={
          <>
            {items.length > 0 && <IconButton label={editing ? "Done editing" : "Edit the titles"} aria-pressed={editing} onClick={() => setEditing(!editing)} icon={editing ? <Check aria-hidden strokeWidth={2} className="size-5" /> : <ListOrdered aria-hidden strokeWidth={1.8} className="size-5" />} />}
            <Menu label="More actions" items={menu} />
          </>
        }
      />
      {!editing && own.notice}
      {items.length === 0 ? (
        <EmptyState ring icon={ordered ? Layers : Tag} title="Nothing in it yet" message={collection.genre ? "Titles come by themselves as their details do." : undefined}>
          <Button onClick={() => setAsking("titles")}><Plus aria-hidden strokeWidth={2} className="size-4.5" />Add titles</Button>
        </EmptyState>
      ) : editing ? (
        <EditTitles collectionId={id} style={style} items={items} onAdd={() => setAsking("titles")} onTakeOut={remove} onMoveTo={(mediaId, to) => save(() => change({ id: mediaId, to }), () => moveTitle(id, mediaId, to))} />
      ) : (
        <>
          <div className="flex flex-col gap-4 desk:grid desk:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] desk:items-start desk:gap-6">
            {next && <WatchNext key={next.item.id} label={next.item.status === "in_progress" ? "Watching now" : "Watch next"} collectionId={id} item={next.item} before={next.before} onMove={(item, status) => move(item, status, true)} />}
            {draw && <WatchNext key={draw.id} label="How about this one" collectionId={id} item={draw} onMove={(item, status) => move(item, status, true)} onAnother={unseen.length > 1 ? pickOne : undefined} />}
            {ordered && !next && (
              <Card as="section" hero aria-label="Watch next" className="flex flex-col gap-1 p-5 desk:p-7">
                <h2 className="eyebrow">Watch next</h2>
                <p className="text-title wrap-anywhere">{upcoming ? upcoming.title : "All seen"}</p>
                {upcoming && <p className="mono text-sm text-ink-2">{outText(upcoming, today)}</p>}
              </Card>
            )}
            {!ordered && !draw && (
              <Card as="section" hero aria-label="Pick one" className="flex flex-col gap-4 p-5 desk:p-7">
                <p className="text-title">{unseen.length === 0 ? "All seen" : `${unseen.length} still to see`}</p>
                {unseen.length > 0 && <Button onClick={pickOne}><Dices aria-hidden strokeWidth={1.8} className="size-4.5" />Pick one for me</Button>}
              </Card>
            )}
            <HowFar items={items} route={ordered ? route : "full"} onRoute={ordered ? changeRoute : undefined} />
          </div>
          <WhichOne items={items.filter(({ detailsState }) => detailsState === "unsure")} />
          <Posters collectionId={id} items={shown} today={today} onMove={move} />
        </>
      )}
      {sheets}
    </div>
  );
}
