"use client";

import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { Chip } from "@/components/Chip";
import { SHELVES, type Shelf } from "@/lib/perfumes";

type Shown = { shelf: Shelf; label: string; count: number; bottles: ReactNode };

/** The shelves in his order, and which of them show. That is in the address, so coming back from a bottle finds it again. */
export function Shelves({ total, shelves }: { total: number; shelves: Shown[] }) {
  const params = useSearchParams();
  const chosen = SHELVES.find((shelf) => shelf === params?.get("shelf")) ?? null;
  const shown = shelves.filter(({ shelf, count }) => count > 0 && (chosen === null || shelf === chosen));
  const choose = (shelf: Shelf | null) => window.history.replaceState(null, "", `/brain/media?kind=perfume${shelf ? `&shelf=${shelf}` : ""}`);

  return (
    <section aria-label="Your perfumes" className="flex flex-col gap-6">
      <div role="group" aria-label="Shelf" className="scroll-quiet -ml-6 -mr-4 flex gap-1.5 overflow-x-auto py-0.5 pl-6 pr-4 desk:mx-0 desk:gap-2 desk:px-0">
        <Chip selected={chosen === null} onClick={() => choose(null)}>All <span className="mono">{total}</span></Chip>
        {shelves.map(({ shelf, label, count }) => <Chip key={shelf} selected={chosen === shelf} onClick={() => choose(shelf)}>{label} <span className="mono">{count}</span></Chip>)}
      </div>
      <div className="shelves">
        {shown.map(({ shelf, label, count, bottles }) => (
          <section key={shelf} aria-label={label} className="shelf" style={{ "--n": count } as React.CSSProperties}>
            <h2 className="eyebrow mb-3 text-ink-2!">{label}</h2>
            {bottles}
          </section>
        ))}
        {shown.length === 0 && <p className="w-full px-1 py-6 text-center text-sm text-ink-2">Nothing here.</p>}
      </div>
    </section>
  );
}
