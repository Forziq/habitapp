"use client";

import { ENERGY_LABELS, ENERGY_LEVELS, type Energy } from "@/lib/energy";

/** Low, Okay or High. The pill slides to the choice, and matching tasks come first. */
export function EnergyPicker({ level, onChoose }: { level: Energy | null; onChoose: (level: Energy) => void }) {
  const index = level === null ? -1 : ENERGY_LEVELS.indexOf(level);
  return (
    <fieldset className="min-w-0 desk:flex desk:items-center">
      <legend className="sr-only">Energy right now</legend>
      <div className="glass flex items-center gap-2 rounded-[14px] p-[3px] desk:rounded-2xl desk:p-1 desk:pl-3.5">
        <span aria-hidden className="eyebrow tracking-[0.06em]! max-desk:hidden">Energy</span>
        <div className="relative grid h-10 flex-1 grid-cols-3 desk:h-11 desk:w-69 desk:flex-none">
          {index >= 0 && (
            <span
              aria-hidden
              style={{ transform: `translateX(${index * 100}%)` }}
              className="absolute inset-y-0 left-0 w-1/3 rounded-[11px] border border-accent bg-accent-soft transition-transform duration-(--glide) ease-(--ease-calm) desk:rounded-xl"
            />
          )}
          {ENERGY_LEVELS.map((value, bars) => (
            <label
              key={value}
              // 44 px to touch on the phone, where the track is a little lower.
              className={`relative -my-0.5 flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-[11px] text-sm font-medium transition-colors duration-fast has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent desk:my-0 ${
                value === level ? "text-ink" : "text-ink-2"
              }`}
            >
              <input type="radio" name="energy" checked={value === level} onChange={() => onChoose(value)} className="sr-only" />
              <span aria-hidden className="flex items-end gap-0.5">
                {[6, 9, 12].map((height, bar) => (
                  <span key={height} style={{ height }} className={`w-[3px] rounded-[1px] bg-current ${bar > bars ? "opacity-30" : ""}`} />
                ))}
              </span>
              {ENERGY_LABELS[value]}
            </label>
          ))}
        </div>
      </div>
    </fieldset>
  );
}
