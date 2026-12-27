"use client";

import { Search, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { fieldClass } from "@/components/Field";
import { perfumeTitle } from "@/lib/perfumes";
import { findPerfumes } from "@/server/actions/perfumes";
import type { FoundPerfume } from "@/server/services/perfumes";

const TYPING_PAUSE_MS = 500;
const MIN_QUERY = 3;

/** Looks up what is typed once he pauses. results: undefined while nothing was asked or it's still looking, null when it can't. */
export function useFindPerfumes() {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; items: FoundPerfume[] | null } | null>(null);
  const asked = query.trim();

  useEffect(() => {
    if (asked.length < MIN_QUERY) return;
    let stale = false;
    const timer = setTimeout(async () => {
      const result = await findPerfumes(asked).catch(() => null);
      if (!stale) setFound({ query: asked, items: result?.ok ? result.data : null });
    }, TYPING_PAUSE_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [asked]);

  const results = asked.length >= MIN_QUERY && found?.query === asked ? found.items : undefined;
  return { query, setQuery, asked, results, looking: asked.length >= MIN_QUERY && results === undefined };
}

export function FindField({ query, onChange }: { query: string; onChange: (query: string) => void }) {
  return (
    <div>
      <label htmlFor="perfume-find" className="text-field-label mb-1.5 block">Name, house or both</label>
      <span className="relative block">
        <Search aria-hidden strokeWidth={1.8} className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-ink-3" />
        <input id="perfume-find" data-autofocus type="search" autoComplete="off" maxLength={120} placeholder="Dior Sauvage" value={query} onChange={(e) => onChange(e.target.value)} className={`${fieldClass} appearance-none pl-11 [&::-webkit-search-cancel-button]:hidden`} />
      </span>
    </div>
  );
}

/** What was found, each strength and version by itself. */
export function FoundList({ results, busy, busyLabel, Icon, onPick }: { results: FoundPerfume[]; /** The one being worked on, by its key. */ busy: string | null; busyLabel: string; Icon: LucideIcon; onPick: (one: FoundPerfume) => void }) {
  return (
    <ul aria-label="Found" className="flex flex-col divide-y divide-line">
      {results.map((one) => (
        <li key={one.externalId}>
          <button type="button" disabled={busy !== null} onClick={() => onPick(one)} className="flex min-h-16 w-full items-center gap-3 rounded-field px-2 py-2 text-left hover:bg-row disabled:opacity-55">
            <span className="min-w-0 flex-1">
              <span className="block font-medium wrap-anywhere">{perfumeTitle(one)}</span>
              <span className="text-small text-ink-2">{[one.house, one.strength].filter(Boolean).join(" · ")}{one.year && <> · <span className="mono">{one.year}</span></>}</span>
            </span>
            {busy === one.externalId ? <span className="text-small text-ink-2">{busyLabel}</span> : <Icon aria-hidden strokeWidth={1.8} className="size-5 shrink-0 text-ink-3" />}
          </button>
        </li>
      ))}
    </ul>
  );
}
