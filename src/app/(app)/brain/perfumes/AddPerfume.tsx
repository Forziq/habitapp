"use client";

import { Plus, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { fieldClass, FieldError } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { useOpenKey } from "@/components/useSheetDialog";
import { isVault, perfumeHref, perfumeTitle, SHELF_LABELS, SHELVES, type Shelf } from "@/lib/perfumes";
import { addForClaude, addFound, findPerfumes } from "@/server/actions/perfumes";
import type { ActionResult } from "@/server/actions/result";
import type { FoundPerfume } from "@/server/services/perfumes";

const TYPING_PAUSE_MS = 500;
const MIN_QUERY = 3;

/** The button with its sheet, for an empty cabinet. */
export function AddPerfume() {
  const [open, setOpen] = useState(false);
  const key = useOpenKey(open);
  return (
    <>
      <Button onClick={() => setOpen(true)}><Plus aria-hidden strokeWidth={2} className="size-4.5" />Add a perfume</Button>
      <AddSheet key={key} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** One search field and the shelf it goes on. Picking a result adds it with its details; one nobody knows goes to Claude. */
export function AddSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [shelf, setShelf] = useState<Shelf>("tried");
  const [found, setFound] = useState<{ query: string; items: FoundPerfume[] | null } | null>(null);
  /** The one being added. */
  const [adding, setAdding] = useState<string | null>(null);
  const [error, setError] = useState<string>();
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

  async function add(key: string, send: () => Promise<ActionResult<number>>, said: string) {
    if (adding) return;
    setAdding(key);
    setError(undefined);
    const result = await send().catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Try again." }));
    setAdding(null);
    if (!result.ok) return setError(result.error);
    pressField();
    onClose();
    toast(said);
    router.push(perfumeHref(result.data));
  }

  const results = asked.length >= MIN_QUERY && found?.query === asked ? found.items : undefined;
  const looking = asked.length >= MIN_QUERY && results === undefined;
  return (
    <Sheet open={open} onClose={onClose} title="Add a perfume" detent="large">
      <div className="flex flex-col gap-4">
        <div>
          <label htmlFor="perfume-find" className="text-field-label mb-1.5 block">Name, house or both</label>
          <span className="relative block">
            <Search aria-hidden strokeWidth={1.8} className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-ink-3" />
            <input id="perfume-find" data-autofocus type="search" autoComplete="off" maxLength={120} placeholder="Dior Sauvage" value={query} onChange={(e) => setQuery(e.target.value)} className={`${fieldClass} appearance-none pl-11 [&::-webkit-search-cancel-button]:hidden`} />
          </span>
        </div>
        <SegmentedControl name="perfume-shelf" legend="Where it goes" options={SHELVES.map((value) => ({ value, label: SHELF_LABELS[value] }))} value={shelf} onChange={setShelf} />
        <div aria-live="polite" className="flex flex-col gap-3">
          {error && <FieldError>{error}</FieldError>}
          {looking && <p className="text-small text-ink-2">Looking…</p>}
          {results && results.length > 0 && (
            <ul aria-label="Found" className="flex flex-col divide-y divide-line">
              {results.map((one) => (
                <li key={one.externalId}>
                  <button type="button" disabled={adding !== null} onClick={() => void add(one.externalId, () => addFound(one, shelf), `${perfumeTitle(one)} added${isVault(one.house) ? "" : ". Claude can colour its bottle"}`)} className="flex min-h-16 w-full items-center gap-3 rounded-field px-2 py-2 text-left hover:bg-row disabled:opacity-55">
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium wrap-anywhere">{perfumeTitle(one)}</span>
                      <span className="text-small text-ink-2">{[one.house, one.strength].filter(Boolean).join(" · ")}{one.year && <> · <span className="mono">{one.year}</span></>}</span>
                    </span>
                    {adding === one.externalId ? <span className="text-small text-ink-2">Adding…</span> : <Plus aria-hidden strokeWidth={1.8} className="size-5 shrink-0 text-ink-3" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {results !== undefined && (
            <div className="flex flex-col items-start gap-3">
              <p className="text-small text-ink-2">{results === null ? "Can’t look perfumes up now. Claude can do it later." : results.length === 0 ? `Nobody knows “${asked}”. Claude can look for it.` : "Not one of these?"}</p>
              <Button variant={results?.length ? "quiet" : "primary"} working={adding === "claude"} disabled={adding !== null} onClick={() => void add("claude", () => addForClaude(asked, shelf), "Added and queued for Claude")}>{adding === "claude" ? "Adding…" : "Add it for Claude"}</Button>
            </div>
          )}
        </div>
      </div>
    </Sheet>
  );
}
