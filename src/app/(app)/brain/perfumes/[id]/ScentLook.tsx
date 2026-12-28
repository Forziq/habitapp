import { PageWash } from "@/components/PageWash";
import { scentStyle } from "@/lib/perfume-colours";
import type { NotesByPhase } from "@/lib/perfumes";
import { NotePicture } from "../Bottle";

/** Where its strongest notes are drawn behind the page: from the left and top in per cent, how wide, how far turned. */
const PLACES = [[74, 4, 300, 14], [4, 40, 250, -18], [88, 46, 260, 24], [38, 66, 220, -10], [2, 84, 240, 12], [66, 86, 300, -16]] as const;

/** How much each phase's colour shows with the slider at `at`, 0 to 1. */
const near = (at: number) => [Math.exp(-((at / 0.3) ** 2)), Math.exp(-(((at - 0.5) / 0.26) ** 2)), Math.exp(-(((at - 1) / 0.34) ** 2))];
export const phaseWeights = (at: number): number[] => near(at);

/** A perfume's page in its own colours, with its strongest notes drawn on them. */
export function ScentLook({ notes, at }: { notes: NotesByPhase; /** The slider, 0 to 1. */ at: number }) {
  const { top, heart, base } = notes;
  const drawn = [top[0], heart[0], base[0], heart[1] ?? top[1], base[1] ?? top[2], top[1] ?? heart[2]].filter((note) => note !== undefined);
  const weights = near(at).map((weight, i) => [`--w${i + 1}`, `${Math.round((0.55 + weight * 0.45) * 100)}%`]);
  return (
    <PageWash css={scentStyle(notes)} weights={Object.fromEntries(weights)}>
      <div className="scent-plants">
        {drawn.map((note, i) => {
          const [left, y, size, turn] = PLACES[i];
          return <span key={i} style={{ left: `${left}%`, top: `${y}%`, width: size, rotate: `${turn}deg` }}><NotePicture note={note} className="h-auto w-full" /></span>;
        })}
      </div>
    </PageWash>
  );
}
