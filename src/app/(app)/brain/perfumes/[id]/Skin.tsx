"use client";

import { PHASE_LABELS, PHASES, type NotesByPhase } from "@/lib/perfumes";
import { NotePicture } from "../Bottle";
import { phaseWeights } from "./ScentLook";

const [WIDTH, HEIGHT, STEP] = [640, 240, 16];

/** One phase as a hill: where it peaks, how wide and how high it is. The last one hardly falls again. */
function hill(peak: number, spread: number, height: number, stays = false): string {
  const points = Array.from({ length: WIDTH / STEP + 1 }, (_, i) => {
    const x = (i * STEP) / WIDTH;
    const level = stays && x > peak ? 1 - (x - peak) * 0.25 : Math.exp(-(((x - peak) / spread) ** 2));
    return `L${i * STEP} ${(HEIGHT - 210 * height * level).toFixed(1)}`;
  });
  return `M0 ${HEIGHT}${points.join("")}L${WIDTH} ${HEIGHT}Z`;
}
const HILLS = [hill(0.04, 0.3, 0.96), hill(0.46, 0.27, 0.84), hill(0.86, 0.42, 0.72, true)];

/** On your skin: from the opening to the dry-down. Phases only, never hours: nobody knows them. */
export function Skin({ notes, at, onSlide }: { notes: NotesByPhase; at: number; onSlide: (at: number) => void }) {
  const now = Math.round(at / 50);
  const weights = phaseWeights(at / 100);
  return (
    <section aria-label="On your skin" className="glass glass-strong overflow-hidden rounded-panel">
      <div aria-hidden className="skin">
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none">
          {[2, 1, 0].map((i) => <path key={i} d={HILLS[i]} fill={`var(--p${i + 1})`} fillOpacity={i === 2 ? 1 : 0.9} />)}
        </svg>
        {PHASES.map((phase, i) => (
          <span key={phase} className="skin-notes" data-phase={phase} style={{ opacity: 0.4 + weights[i] * 0.6 }}>
            {notes[phase].slice(0, 4).map((note) => <NotePicture key={note.name} note={note} className="skin-note" />)}
          </span>
        ))}
        <span className="skin-now" style={{ left: `${at}%` }} />
      </div>
      <input type="range" min={0} max={100} value={at} aria-label="Time on skin" aria-valuetext={PHASE_LABELS[PHASES[now]].name} onChange={(event) => onSlide(Number(event.target.value))} className="skin-slider" />
      <div className="grid grid-cols-3 px-2.5 pb-3 desk:px-4.5 desk:pb-3.5">
        {PHASES.map((phase, i) => (
          <button key={phase} type="button" aria-pressed={i === now} onClick={() => onSlide(i * 50)} className={`min-h-13 rounded-field px-2 ${["text-left", "text-center", "text-right"][i]}`}>
            <span className={`block ${i === now ? "text-xl font-semibold tracking-tight" : "font-medium text-ink-2"}`}>{PHASE_LABELS[phase].name}</span>
            <span className="text-small text-ink-2">{PHASE_LABELS[phase].when}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
