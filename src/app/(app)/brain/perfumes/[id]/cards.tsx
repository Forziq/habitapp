import Link from "next/link";
import { FAMILY_LABELS, noteLook } from "@/lib/perfume-notes";
import { besideOf, bottleOf } from "@/lib/perfume-shapes";
import { character, closest, knownNotes } from "@/lib/perfume-taste";
import { perfumeHref } from "@/lib/perfumes";
import type { PerfumeView } from "@/server/services/perfumes";
import { Bottle } from "../Bottle";
import { NoteScoreRow, ScentCard, Stars } from "../parts";

type Props = { perfume: PerfumeView; all: PerfumeView[] };
const count = (n: number, word: string) => <><span className="mono">{n}</span> {word}{n === 1 ? "" : "s"}</>;

/** What kinds of notes it has, and where it sits among everything on his shelves. */
export function Character({ perfume, all }: Props) {
  const { families, scales } = character(perfume, all.filter(({ id }) => id !== perfume.id));
  const most = families[0].notes.length;
  return (
    <ScentCard title="Its character">
      <ul className="flex flex-col gap-3">
        {families.map(({ family, notes }) => {
          const colours = notes.map((note) => noteLook(note).colour);
          return (
            <li key={family} className="flex flex-col gap-1.5">
              <span className="flex justify-between gap-3"><span className="font-medium">{FAMILY_LABELS[family]}</span><span className="text-small text-ink-2">{count(notes.length, "note")}</span></span>
              <span aria-hidden className="h-3 overflow-hidden rounded-full bg-track"><span className="bar-x block h-full origin-left rounded-full" style={{ width: `${(notes.length / most) * 100}%`, background: `linear-gradient(90deg, ${[...colours, colours.at(-1)].join(", ")})` }} /></span>
            </li>
          );
        })}
      </ul>
      {scales && (
        <div className="flex flex-col gap-2.5">
          <Scale from="Fresh" to="Warm" at={scales.warm} />
          <Scale from="Light" to="Deep" at={scales.deep} />
          <p className="text-small text-ink-2">Beside everything on your shelves</p>
        </div>
      )}
    </ScentCard>
  );
}

function Scale({ from, to, at }: { from: string; to: string; at: number }) {
  return (
    <div role="img" aria-label={`${at < 40 ? from : at > 60 ? to : `Between ${from.toLowerCase()} and ${to.toLowerCase()}`}`} className="grid grid-cols-[2.75rem_1fr_2.75rem] items-center gap-2.5 text-sm font-medium">
      <span aria-hidden>{from}</span>
      <span aria-hidden className="scent-rail"><i style={{ left: `${at}%` }} /></span>
      <span aria-hidden className="text-right">{to}</span>
    </div>
  );
}

/** The three on his shelves with the most notes in common. */
export function Closest({ perfume, all }: Props) {
  return (
    <ScentCard title="Closest on your shelves">
      <ul className="grid grid-cols-3 gap-2">
        {closest(perfume, all).map(({ perfume: other, shared }) => (
          <li key={other.id}>
            <Link href={perfumeHref(other.id)} className="flex flex-col items-center rounded-button pb-1 text-center">
              <Bottle bottle={bottleOf(other)} beside={besideOf(other, all)} shelf={other.shelf} className="w-19 desk:w-23" />
              <span className="mt-1 text-sm font-medium wrap-anywhere">{other.title}</span>
              <span className="text-xs text-ink-2">{count(shared, "note")} shared</span>
              {other.rating !== null && other.shelf !== "try" && <Stars value={other.rating} />}
            </Link>
          </li>
        ))}
      </ul>
    </ScentCard>
  );
}
Closest.has = (perfume: PerfumeView, all: PerfumeView[]) => closest(perfume, all).length > 0;

/** What he makes of its notes elsewhere. */
export function KnownNotes({ perfume, all }: Props) {
  return (
    <ScentCard title="Its notes, by your stars" note="From the other perfumes you rated">
      <ul className="flex flex-col gap-2.5">{knownNotes(perfume, all).map(({ name, family, count: n, average }) => <NoteScoreRow key={name} note={{ name, family }} count={n} average={average} />)}</ul>
    </ScentCard>
  );
}
KnownNotes.has = (perfume: PerfumeView, all: PerfumeView[]) => knownNotes(perfume, all).length > 0;

/** Whether his taste goes by these stars or by another version's. Only said when there are two, or the bottle was the trouble. */
export function GoesBy({ perfume: { goesBy }, all }: Props) {
  const other = all.find(({ id }) => id === goesBy.other);
  if (goesBy.cheap) return <p className="text-small text-ink-2">You said it smells cheap, so it doesn’t count towards your taste</p>;
  if (!other) return null;
  const name = <Link data-inline-link href={perfumeHref(other.id)} className="font-medium text-ink underline underline-offset-2">{other.title}{other.house && ` by ${other.house}`}</Link>;
  const stars = other.rating !== null && <> (<span className="mono">{other.rating}</span>)</>;
  return <p className="text-small text-balance text-ink-2">{goesBy.counts ? <>Your taste goes by this one, not {name}{stars}</> : <>Your taste goes by {name}{stars}, not this one</>}</p>;
}
