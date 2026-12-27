import Link from "next/link";
import { Badge } from "@/components/Badge";
import { taste, type NoteScore } from "@/lib/perfume-taste";
import { besideOf, bottleOf } from "@/lib/perfume-shapes";
import { perfumeHref, SHELF_LABELS, SHELVES } from "@/lib/perfumes";
import type { PerfumeView } from "@/server/services/perfumes";
import { AddPerfume } from "./AddPerfume";
import { Bottle } from "./Bottle";
import { CabinetHeader } from "./CabinetHeader";
import { NoteScoreRow, ScentCard, Stars } from "./parts";
import { Shelves } from "./Shelves";

/** Media → Perfumes: his bottles on their shelves, and what his stars say about notes. */
export function PerfumeCabinet({ perfumes, larping }: { perfumes: PerfumeView[]; larping: boolean }) {
  if (perfumes.length === 0) {
    return (
      <div className="flex flex-col gap-6">
        <CabinetHeader empty />
        <div className="flex flex-col items-center gap-5 py-10 text-center">
          <Bottle bottle={{ shape: "cylinder", look: null, notes: { top: [], heart: [], base: [] } }} shelf="try" className="w-28" />
          <p className="text-title text-balance">No perfumes yet</p>
          <AddPerfume />
        </div>
      </div>
    );
  }
  const shelves = SHELVES.map((shelf) => ({ shelf, label: SHELF_LABELS[shelf], perfumes: perfumes.filter((perfume) => perfume.shelf === shelf) }));
  const said = taste(perfumes);
  return (
    <div className="flex flex-col gap-6">
      <CabinetHeader larping={larping} />
      <Shelves
        total={perfumes.length}
        shelves={shelves.map(({ shelf, label, perfumes: list }) => ({
          shelf,
          label,
          count: list.length,
          bottles: <ul className="shelf-row">{list.map((perfume) => <OnShelf key={perfume.id} perfume={perfume} all={perfumes} />)}</ul>,
        }))}
      />
      {said && (
        <ScentCard title="Your taste">
          <div className="grid gap-6 desk:grid-cols-2 desk:gap-9">
            <Side label="You rate highest" scores={said.highest} />
            <Side label="You rate lowest" scores={said.lowest} />
          </div>
        </ScentCard>
      )}
    </div>
  );
}

function Side({ label, scores }: { label: string; scores: NoteScore[] }) {
  return (
    <div>
      <h3 className="eyebrow text-ink-2!">{label}</h3>
      <ul className="mt-2.5 flex flex-col gap-2.5">{scores.map(({ name, family, count, average }) => <NoteScoreRow key={name} note={{ name, family }} count={count} average={average} />)}</ul>
    </div>
  );
}

function OnShelf({ perfume, all }: { perfume: PerfumeView; all: PerfumeView[] }) {
  const { id, title, house, shelf, rating, queued } = perfume;
  return (
    <li className="on-shelf">
      <Link href={perfumeHref(id)} className="flex flex-col items-center rounded-button pb-1 text-center">
        <Bottle bottle={bottleOf(perfume)} beside={besideOf(perfume, all)} shelf={shelf} className="w-24.5 desk:w-27" />
        <span aria-hidden className="plank" />
        <span className="px-1 text-sm font-medium wrap-anywhere desk:text-control">{title}</span>
        {house && <span className="px-1 text-xs text-ink-2 desk:text-small">{house}</span>}
        {rating !== null && shelf !== "try" && <Stars value={rating} />}
        {queued && <Badge tone="dashed" className="mt-1">For Claude</Badge>}
      </Link>
    </li>
  );
}
