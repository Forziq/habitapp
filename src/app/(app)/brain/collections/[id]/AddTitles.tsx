"use client";

import { Plus, Search } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/Button";
import { FieldError, fieldClass } from "@/components/Field";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { plainTitle } from "@/lib/media";
import { addTitles } from "@/server/actions/collections";
import { PickTitles, type Pickable } from "../../PickTitles";

const SHOWN = 30;

/** Titles he has already, to tick, and the way to one he hasn't. */
export function AddTitles({ open, collectionId, others, onNew, onClose }: { open: boolean; collectionId: number; others: Pickable[]; onNew: () => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const wanted = plainTitle(query);
  const fitting = others.filter(({ title, creator }) => plainTitle(`${title} ${creator}`).includes(wanted));
  // What he ticked stays in sight while he looks for the next one.
  const shown = [...others.filter(({ id }) => picked.includes(id)), ...fitting.filter(({ id }) => !picked.includes(id)).slice(0, SHOWN)];

  async function add() {
    setSaving(true);
    const result = await addTitles(collectionId, picked).catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Try again." }));
    setSaving(false);
    if (!result.ok) return setError(result.error);
    pressField();
    onClose();
  }

  return (
    <Sheet open={open} onClose={onClose} title="Add titles" detent="large" primaryAction={{ label: saving ? "Saving…" : picked.length > 0 ? `Add ${picked.length}` : "Add", onClick: add, disabled: picked.length === 0, working: saving }}>
      <div className="flex flex-col gap-4">
        <span className="relative block">
          <Search aria-hidden strokeWidth={1.8} className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-ink-3" />
          <input data-autofocus type="search" aria-label="Find a title" autoComplete="off" maxLength={200} placeholder="Find a title you have" value={query} onChange={(e) => setQuery(e.target.value)} className={`${fieldClass} appearance-none pl-11 [&::-webkit-search-cancel-button]:hidden`} />
        </span>
        <Button variant="quiet" size="small" onClick={onNew} className="self-start"><Plus aria-hidden strokeWidth={2} className="size-4.5" />One you don’t have yet</Button>
        {shown.length > 0 ? <PickTitles label="Your titles" items={shown} picked={picked} onChange={setPicked} /> : <p className="py-4 text-center text-sm text-ink-2">Nothing matches.</p>}
        {error && <FieldError>{error}</FieldError>}
      </div>
    </Sheet>
  );
}
