"use client";

import { Check, ThumbsDown, ThumbsUp } from "lucide-react";
import { useOptimistic, useRef, useState, type ReactNode } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { BackLink, PhoneBar } from "@/components/PageHeader";
import { SegmentedControl } from "@/components/SegmentedControl";
import { pressField } from "@/components/shell/press";
import { nextSaid, PHASE_LABELS, PHASES, SAID_WORDS, SHELF_LABELS, SHELVES, type NoteView, type Phase, type Shelf } from "@/lib/perfumes";
import { bottleOf, type BottleData } from "@/lib/perfume-shapes";
import { strengthInWords, type InWords } from "@/lib/perfume-words";
import { sayNote, updatePerfume } from "@/server/actions/perfumes";
import type { PerfumeView } from "@/server/services/perfumes";
import { RatingField } from "../../parts";
import { Bottle } from "../Bottle";
import { Meanings } from "../InWords";
import { NoteTile } from "../parts";
import { MissingShape, Suggestions } from "./Suggestions";
import { PerfumeMenu, type Original } from "./PerfumeMenu";
import { ScentLook } from "./ScentLook";
import { Skin } from "./Skin";
import { useSave } from "./useSave";

const BACK = { href: "/brain/media?kind=perfume", label: "Perfumes" };
const LONG_NAME = 14;

/** One perfume in its own colours: what it is, what he makes of it, its bottle and its notes, and how they unfold on skin. */
export function PerfumeScreen({ perfume, beside, words, originals, goesBy, children }: { perfume: PerfumeView; beside: BottleData | null; words: InWords | null; /** What an Essence Vault one may be inspired by. */ originals: Original[]; /** Which version his taste goes by, when it matters. */ goesBy: ReactNode; children: ReactNode }) {
  const { id, title, house, strength, year, notes, look, take, vault } = perfume;
  const save = useSave();
  const heading = useRef<HTMLHeadingElement>(null);
  const [shelf, showShelf] = useOptimistic(perfume.shelf);
  const [rating, showRating] = useOptimistic(perfume.rating);
  const [inside, setInside] = useState(false);
  /** The slider under the notes, 0 to 100. */
  const [at, setAt] = useState(0);
  const phase = PHASES[Math.round(at / 50)];
  const known = PHASES.some((one) => notes[one].length > 0);
  const hasBottle = look !== null || vault;
  const strengthSaid = strengthInWords(strength);
  const menu = <PerfumeMenu perfume={perfume} originals={originals} />;

  function move(next: Shelf) {
    if (next === shelf) return;
    pressField();
    save(() => showShelf(next), () => updatePerfume(id, { shelf: next }), `${title} is on ${SHELF_LABELS[next]}`);
  }

  function slide(next: number) {
    setAt(next);
    if (hasBottle) setInside(true);
  }

  return (
    <div className="flex flex-col gap-6 desk:gap-7" data-phase={phase}>
      <ScentLook notes={notes} at={at / 100} />
      <header>
        <PhoneBar title={title} back={BACK} actions={menu} heading={heading} />
        <div className="flex min-h-11 items-center justify-between"><span className="max-desk:hidden"><BackLink {...BACK} /></span><span className="max-desk:hidden">{menu}</span></div>
        <section aria-label={title} className="scent-hero">
          <div className="flex min-w-0 flex-col items-stretch gap-3.5 desk:items-start desk:gap-4.5">
            {house && <p className="eyebrow text-ink-2!">{house}</p>}
            <h1 ref={heading} data-long={title.length > LONG_NAME ? "" : undefined} className="scent-name">{title}</h1>
            {(strength || year) && <p className="text-ink-2">{strength}{strength && year ? " · " : ""}{year && <span className="mono">{year}</span>}</p>}
            {words && <p className="text-lg font-medium">{words.short}</p>}
            {shelf === "try" ? (
              <Button className="desk:self-start" onClick={() => move("tried")}><Check aria-hidden strokeWidth={2} className="size-4.5" />I’ve tried it</Button>
            ) : (
              <RatingField hideLegend value={rating} onChange={(next) => { pressField(); save(() => showRating(next), () => updatePerfume(id, { rating: next })); }}>
                <span aria-hidden className="mono ml-3 text-[1.625rem]">{rating ?? "–"}</span>
              </RatingField>
            )}
            {goesBy}
            {take && <p className="text-xl text-balance wrap-anywhere desk:text-2xl">{take}</p>}
            <SegmentedControl name="perfume-place" legend="Shelf" hideLegend className="w-full desk:max-w-107" options={SHELVES.map((value) => ({ value, label: SHELF_LABELS[value] }))} value={shelf} onChange={move} />
          </div>
          <div className="scent-stand">
            <Bottle big bottle={bottleOf(perfume)} beside={beside} shelf={shelf} inside={inside && known} className="scent-bottle" />
            {hasBottle && known && <SegmentedControl name="perfume-inside" legend="Show" hideLegend className="w-full max-w-65" options={[{ value: "bottle", label: "The bottle" }, { value: "inside", label: "What’s in it" }]} value={inside ? "inside" : "bottle"} onChange={(value) => setInside(value === "inside")} />}
          </div>
          <div className="flex min-w-0 flex-col justify-center gap-5">
            {known ? PHASES.map((one, i) => notes[one].length > 0 && <Layer key={one} phase={one} index={i} current={phase === one} perfumeId={id} notes={notes[one]} />) : (
              <div className="flex flex-col items-center gap-1 p-5 text-center">
                <p className="font-medium">No notes yet</p>
                <p className="text-small text-ink-2">The page takes its colours from them.</p>
              </div>
            )}
          </div>
        </section>
      </header>
      <MissingShape perfume={perfume} />
      <Suggestions perfume={perfume} />
      {words && (
        <section aria-label="In plain words" className="glass glass-strong grid gap-5 rounded-panel p-5 desk:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] desk:gap-9 desk:p-6">
          <div className="flex flex-col items-start gap-2.5">
            <h2 className="text-lg font-semibold tracking-tight">In plain words</h2>
            <p className="wrap-anywhere">{perfume.plain || words.story}</p>
            {perfume.plain && <Badge tone="good">Added by Claude</Badge>}
            {strengthSaid && <p className="text-sm text-ink-2">{strength} is {strengthSaid}.</p>}
          </div>
          <Meanings meanings={words.meanings} className="content-start" />
        </section>
      )}
      {known && <Skin notes={notes} at={at} onSlide={slide} />}
      {children}
    </div>
  );
}

/** The notes of one phase. A press says he likes a note, a second that it isn't for him, a third takes it back. */
function Layer({ phase, index, current, perfumeId, notes }: { phase: Phase; index: number; current: boolean; perfumeId: number; notes: NoteView[] }) {
  const save = useSave();
  const [shown, say] = useOptimistic(notes, (list, { name, said }: Pick<NoteView, "name" | "said">) => list.map((note) => (note.name === name ? { ...note, said } : note)));
  return (
    <div role="group" aria-label={PHASE_LABELS[phase].name}>
      <p aria-hidden className={`eyebrow mb-2.5 flex items-center gap-2.5 ${current ? "font-semibold text-ink!" : "text-ink-2!"}`}>
        <span className={`scent-drop ${current ? "scale-145" : ""}`} style={{ background: `var(--p${index + 1})` }} />
        {PHASE_LABELS[phase].name}
      </p>
      <div className="flex flex-wrap gap-2">
        {shown.map((note) => {
          const next = nextSaid(note.said);
          return (
            <button key={note.name} type="button" data-said={note.said} aria-label={`${note.name}, ${SAID_WORDS[`${note.said}`]}`} onClick={() => save(() => say({ name: note.name, said: next }), () => sayNote(perfumeId, note.name, next), `${note.name}: ${SAID_WORDS[`${next}`]}`)} className="scent-note">
              <NoteTile note={note} className="size-10 rounded-[11px]" />
              <span className="wrap-anywhere">{note.name}</span>
              {note.said === 1 && <ThumbsUp aria-hidden strokeWidth={1.8} className="size-4 shrink-0" />}
              {note.said === -1 && <ThumbsDown aria-hidden strokeWidth={1.8} className="size-4 shrink-0" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
