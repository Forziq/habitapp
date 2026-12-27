"use client";

import { useEffect, useRef } from "react";
import { Chip } from "@/components/Chip";
import { MEDIA_KINDS, MEDIA_WORDS, type MediaKind } from "@/lib/media";

export type KindShown = MediaKind | "perfume" | null;

/**
 * What Media shows. Six don't fit one line of the phone, so the row scrolls sideways and starts at the chosen one.
 * Perfumes are a page of their own, drawn on the server; the others switch in place when `onChoose` is given.
 */
export function KindChips({ kind, onChoose }: { kind: KindShown; onChoose?: (kind: MediaKind | null) => void }) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chosen = row.current?.querySelector<HTMLElement>("[aria-pressed=true], [aria-current=page]");
    if (row.current && chosen) row.current.scrollLeft = chosen.offsetLeft - (row.current.clientWidth - chosen.offsetWidth) / 2;
  }, [kind]);

  const chip = (one: MediaKind | null, label: string) => (onChoose ? { selected: kind === one, onClick: () => onChoose(one), children: label } : { selected: kind === one, href: one ? `/brain/media?kind=${one}` : "/brain/media", children: label });
  return (
    <div ref={row} role="group" aria-label="Kind" className="scroll-quiet relative -ml-6 -mr-4 flex gap-1.5 overflow-x-auto py-0.5 pl-6 pr-4 desk:mx-0 desk:gap-2 desk:px-0">
      <Chip {...chip(null, "All")} />
      {MEDIA_KINDS.map((one) => <Chip key={one} {...chip(one, MEDIA_WORDS[one].many)} />)}
      <Chip selected={kind === "perfume"} href="/brain/media?kind=perfume">Perfumes</Chip>
    </div>
  );
}
