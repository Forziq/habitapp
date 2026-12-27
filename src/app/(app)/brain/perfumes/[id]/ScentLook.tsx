import { scentStyle } from "@/lib/perfume-colours";
import { PHASES, type NotesByPhase } from "@/lib/perfumes";
import { NotePicture } from "../Bottle";

/** Where its strongest notes are drawn behind the page: from the left and top in per cent, how wide, how far turned. */
const PLACES = [[74, 4, 300, 14], [4, 40, 250, -18], [88, 46, 260, 24], [38, 66, 220, -10], [2, 84, 240, 12], [66, 86, 300, -16]] as const;

/** How much each phase's colour shows with the slider at `at`, 0 to 1. */
const near = (at: number) => [Math.exp(-((at / 0.3) ** 2)), Math.exp(-(((at - 0.5) / 0.26) ** 2)), Math.exp(-(((at - 1) / 0.34) ** 2))];
export const phaseWeights = (at: number): number[] => near(at);

/**
 * Around a perfume's page, like trading's SideLook: the field, the sidebar, the tab bar and every accent-coloured part take
 * this perfume's colours (perfumes.css). It comes with the page from the server, so the first paint has it, and goes with it.
 */
export function ScentLook({ notes, at }: { notes: NotesByPhase; /** The slider, 0 to 1. */ at: number }) {
  const { top, heart, base } = notes;
  const drawn = [top[0], heart[0], base[0], heart[1] ?? top[1], base[1] ?? top[2], top[1] ?? heart[2]].filter((note) => note !== undefined);
  const weights = near(at).map((weight, i) => [`--w${i + 1}`, `${Math.round((0.55 + weight * 0.45) * 100)}%`]);
  return (
    <>
      <style data-scent-style>{scentStyle(notes)}</style>
      <div data-scent={PHASES.some((phase) => notes[phase].length > 0) ? "notes" : "none"} data-backdrop aria-hidden className="scent">
        <div className="scent-wash" style={Object.fromEntries(weights)} />
        <div className="scent-plants">
          {drawn.map((note, i) => {
            const [left, y, size, turn] = PLACES[i];
            return <span key={i} style={{ left: `${left}%`, top: `${y}%`, width: size, rotate: `${turn}deg` }}><NotePicture note={note} className="h-auto w-full" /></span>;
          })}
        </div>
      </div>
    </>
  );
}
