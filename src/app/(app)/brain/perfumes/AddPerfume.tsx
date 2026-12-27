"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/Button";
import { FieldError } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { useOpenKey } from "@/components/useSheetDialog";
import { isVault, perfumeHref, perfumeTitle, SHELF_LABELS, SHELVES, type Shelf } from "@/lib/perfumes";
import { addForClaude, addFound } from "@/server/actions/perfumes";
import type { ActionResult } from "@/server/actions/result";
import { FindField, FoundList, useFindPerfumes } from "./find";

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
  const [shelf, setShelf] = useState<Shelf>("tried");
  const { query, setQuery, asked, results, looking } = useFindPerfumes();
  /** The one being added. */
  const [adding, setAdding] = useState<string | null>(null);
  const [error, setError] = useState<string>();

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

  return (
    <Sheet open={open} onClose={onClose} title="Add a perfume" detent="large">
      <div className="flex flex-col gap-4">
        <FindField query={query} onChange={setQuery} />
        <SegmentedControl name="perfume-shelf" legend="Where it goes" options={SHELVES.map((value) => ({ value, label: SHELF_LABELS[value] }))} value={shelf} onChange={setShelf} />
        <div aria-live="polite" className="flex flex-col gap-3">
          {error && <FieldError>{error}</FieldError>}
          {looking && <p className="text-small text-ink-2">Looking…</p>}
          {results && results.length > 0 && <FoundList results={results} busy={adding} busyLabel="Adding…" Icon={Plus} onPick={(one) => void add(one.externalId, () => addFound(one, shelf), `${perfumeTitle(one)} added${isVault(one.house) ? "" : ". Claude can colour its bottle"}`)} />}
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
