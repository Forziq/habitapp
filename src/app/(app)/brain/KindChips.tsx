"use client";

import { useEffect, useRef } from "react";
import { Chip } from "@/components/Chip";
import { MEDIA_TABS, TAB_NAMES, type MediaTab } from "@/lib/media";

export type KindShown = MediaTab | "perfume" | null;

/**
 * What Media shows. Five hardly fit one line of the phone, so the row scrolls sideways and starts at the chosen one.
 * Perfumes are a page of their own, drawn on the server; the others switch in place when `onChoose` is given.
 */
export function KindChips({ kind, onChoose }: { kind: KindShown; onChoose?: (kind: MediaTab | null) => void }) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chosen = row.current?.querySelector<HTMLElement>("[aria-pressed=true], [aria-current=page]");
    if (row.current && chosen) row.current.scrollLeft = chosen.offsetLeft - (row.current.clientWidth - chosen.offsetWidth) / 2;
  }, [kind]);

  const chip = (one: MediaTab | null, label: string) => (onChoose ? { selected: kind === one, onClick: () => onChoose(one), children: label } : { selected: kind === one, href: one ? `/brain/media?kind=${one}` : "/brain/media", children: label });
  return (
    <div ref={row} role="group" aria-label="Kind" className="scroll-quiet relative -ml-6 -mr-4 flex gap-1.5 overflow-x-auto py-0.5 pl-6 pr-4 desk:mx-0 desk:gap-2 desk:px-0">
      <Chip {...chip(null, "All")} />
      {MEDIA_TABS.map((one) => <Chip key={one} {...chip(one, TAB_NAMES[one])} />)}
      <Chip selected={kind === "perfume"} href="/brain/media?kind=perfume">Perfumes</Chip>
    </div>
  );
}
