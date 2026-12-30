"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { Chip } from "@/components/Chip";
import { SEASONS, SHELVES, suitsWhen, TIMES, whenWords, type Season, type Shelf, type TimeOfDay } from "@/lib/perfumes";

type Shown = { shelf: Shelf; label: string; bottles: { id: number; /** When he'd wear it, Claude's ideas too. */ ticks: string[]; bottle: ReactNode }[] };
type Choice = { shelf: Shelf | null; season: Season | null; time: TimeOfDay | null };

const ROW = "scroll-quiet -ml-6 -mr-4 flex gap-1.5 overflow-x-auto py-0.5 pl-6 pr-4 desk:mx-0 desk:gap-2 desk:px-0";

/** The shelves in his order, narrowed to one of them, a season and a time of day. That is in the address, so coming back from a bottle finds it again. */
export function Shelves({ shelves }: { shelves: Shown[] }) {
  const params = useSearchParams();
  const asked = <T extends string>(options: readonly T[], name: string) => options.find((option) => option === params?.get(name)) ?? null;
  const chosen: Choice = { shelf: asked(SHELVES, "shelf"), season: asked(SEASONS, "season"), time: asked(TIMES, "time") };
  const { shelf: only, season, time } = chosen;
  const fitting = shelves.map(({ bottles, ...shelf }) => ({ ...shelf, bottles: bottles.filter(({ ticks }) => suitsWhen(ticks, season, time)) }));
  const shown = fitting.filter(({ shelf, bottles }) => bottles.length > 0 && (only === null || shelf === only));

  // Come back to, the row starts where the chosen season can be seen.
  const when = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = when.current;
    const picked = row?.querySelector<HTMLElement>("[aria-label=Season] [aria-pressed=true]");
    if (row && picked) row.scrollLeft = picked.offsetLeft + picked.offsetWidth - row.clientWidth + 16;
  }, []);

  function choose(change: Partial<Choice>) {
    const next = new URLSearchParams({ kind: "perfume" });
    for (const [name, value] of Object.entries({ ...chosen, ...change })) if (value !== null) next.set(name, value);
    window.history.replaceState(null, "", `/brain/media?${next}`);
  }

  return (
    <section aria-label="Your perfumes" className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <div role="group" aria-label="Shelf" className={ROW}>
          <Chip selected={only === null} onClick={() => choose({ shelf: null })}>All <span className="mono">{fitting.reduce((sum, { bottles }) => sum + bottles.length, 0)}</span></Chip>
          {fitting.map(({ shelf, label, bottles }) => <Chip key={shelf} selected={only === shelf} onClick={() => choose({ shelf })}>{label} <span className="mono">{bottles.length}</span></Chip>)}
        </div>
        {/* A second press takes one off again. */}
        <div ref={when} className={`relative ${ROW}`}>
          <div role="group" aria-label="Time of day" className="flex gap-1.5 desk:gap-2">
            {TIMES.map((one) => <Chip key={one} selected={time === one} onClick={() => choose({ time: time === one ? null : one })}>{one}</Chip>)}
          </div>
          <span aria-hidden className="my-2.5 w-px shrink-0 bg-line" />
          <div role="group" aria-label="Season" className="flex gap-1.5 desk:gap-2">
            {SEASONS.map((one) => <Chip key={one} selected={season === one} onClick={() => choose({ season: season === one ? null : one })}>{one}</Chip>)}
          </div>
        </div>
      </div>
      <div className="shelves">
        {shown.map(({ shelf, label, bottles }) => (
          <section key={shelf} aria-label={label} className="shelf" style={{ "--n": bottles.length } as React.CSSProperties}>
            <h2 className="eyebrow mb-3 text-ink-2!">{label}</h2>
            <ul className="shelf-row">{bottles.map(({ bottle }) => bottle)}</ul>
          </section>
        ))}
        {shown.length === 0 && <p className="w-full px-1 py-6 text-center text-sm text-ink-2">{season || time ? `Nothing here for ${whenWords(season, time)}.` : "Nothing here."}</p>}
      </div>
    </section>
  );
}
