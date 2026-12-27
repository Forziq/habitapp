"use client";

import { ChevronLeft, Gauge } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/Button";
import { FieldError } from "@/components/Field";
import { Ring } from "@/components/Ring";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { VERDICTS, type Match, type NoteReason } from "@/lib/perfume-match";
import { perfumeHref, perfumeTitle, type Shelf } from "@/lib/perfumes";
import { addFound, checkFound } from "@/server/actions/perfumes";
import type { Checked } from "@/server/services/perfume-check";
import type { FoundPerfume } from "@/server/services/perfumes";
import { FindField, FoundList, useFindPerfumes } from "./find";
import { Meanings } from "./InWords";
import { NoteTile, Stars } from "./parts";

/** A quick look at one he doesn't have: how well it fits his taste and what it smells like. Nothing is saved until he says so. */
export function CheckSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { query, setQuery, asked, results, looking } = useFindPerfumes();
  const [checking, setChecking] = useState<string | null>(null);
  const [checked, setChecked] = useState<{ found: FoundPerfume; result: Checked } | null>(null);
  const [error, setError] = useState<string>();
  const [adding, setAdding] = useState<Shelf | null>(null);
  const router = useRouter();
  const toast = useToast();
  const onShelf = checked?.result.onShelf ?? null;

  async function add(found: FoundPerfume, shelf: "try" | "tried") {
    if (adding) return;
    setAdding(shelf);
    const result = await addFound(found, shelf).catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Try again." }));
    setAdding(null);
    if (!result.ok) return toast(result.error, { tone: "error" });
    pressField();
    onClose();
    if (shelf === "try") return toast(`${perfumeTitle(found)} is on To try`);
    router.push(perfumeHref(result.data));
  }

  /** What can be done with the one that was checked, always in reach at the foot. */
  const actions = checked && (onShelf !== null
    ? { primaryAction: { label: "Open it on your shelves", onClick: () => { onClose(); router.push(perfumeHref(onShelf)); } } }
    : {
        primaryAction: { label: adding === "try" ? "Adding…" : "Put it on To try", working: adding === "try", disabled: adding !== null, onClick: () => void add(checked.found, "try") },
        secondaryAction: { label: adding === "tried" ? "Adding…" : "I’ve tried it", disabled: adding !== null, onClick: () => void add(checked.found, "tried") },
      });

  async function check(found: FoundPerfume) {
    setChecking(found.externalId);
    setError(undefined);
    const result = await checkFound(found).catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Try again." }));
    setChecking(null);
    if (!result.ok) return setError(result.error);
    setChecked({ found, result: result.data });
  }

  return (
    <Sheet open={open} onClose={onClose} title="Check a perfume" detent="large" {...actions}>
      {checked ? (
        <Result {...checked} onBack={() => setChecked(null)} />
      ) : (
        <div className="flex flex-col gap-4">
          <FindField query={query} onChange={setQuery} />
          <div aria-live="polite" className="flex flex-col gap-3">
            {error && <FieldError>{error}</FieldError>}
            {asked === "" && <p className="text-small text-ink-2">See how well it fits your taste before you try it</p>}
            {looking && <p className="text-small text-ink-2">Looking…</p>}
            {results === null && <p className="text-small text-ink-2">Can’t look perfumes up now. Try again later.</p>}
            {results?.length === 0 && <p className="text-small text-ink-2">Nobody knows “{asked}”</p>}
            {results && results.length > 0 && <FoundList results={results} busy={checking} busyLabel="Checking…" Icon={Gauge} onPick={(one) => void check(one)} />}
          </div>
        </div>
      )}
    </Sheet>
  );
}

function Result({ found, result: { match, words, toRate }, onBack }: { found: FoundPerfume; result: Checked; onBack: () => void }) {
  return (
    <div className="flex flex-col gap-5">
      <Button variant="ghost" size="small" onClick={onBack} className="-ml-3 -mt-2 self-start"><ChevronLeft aria-hidden strokeWidth={1.8} className="size-5" />Check another</Button>
      <section aria-label="Match" className="flex items-center gap-5">
        {match && <Figure match={match} />}
        <div className="min-w-0">
          <p className="text-title wrap-anywhere">{perfumeTitle(found)}</p>
          <p className="text-small mt-0.5 text-ink-2">{[found.house, found.strength].filter(Boolean).join(" · ")}</p>
          <p className="mt-2 font-medium">{match ? (match.unsure ? "Hard to say yet" : VERDICTS[match.verdict]) : words === null ? "Its notes aren’t known" : "No match yet"}</p>
          {match?.unsure && <p className="text-small text-ink-2"><span className="mono">{match.total - match.known}</span> of its <span className="mono">{match.total}</span> notes are new to you</p>}
          {!match && words && toRate > 0 && <p className="text-small text-ink-2">Rate <span className="mono">{toRate}</span> more and it can tell</p>}
        </div>
      </section>
      {words && (
        <section aria-label="In plain words" className="flex flex-col gap-1.5">
          <h3 className="eyebrow text-ink-2!">In plain words</h3>
          <p className="font-medium">{words.short}</p>
          <p className="text-sm">{words.story}</p>
          <p className="text-sm text-ink-2">{words.suits}</p>
        </section>
      )}
      {match && <Reasons label="Speaks for it" notes={match.pros} />}
      {match && <Reasons label="Speaks against it" notes={match.cons} />}
      {match && match.closest.length > 0 && (
        <section aria-label="Closest to yours">
          <h3 className="eyebrow text-ink-2!">Closest to yours</h3>
          <ul className="mt-2 flex flex-col divide-y divide-line">
            {match.closest.map(({ id, title, rating, shared }) => <li key={id} className="flex min-h-11 items-center justify-between gap-3 py-1.5"><span className="min-w-0 wrap-anywhere"><span className="font-medium">{title}</span> <span className="text-small text-ink-2"><span className="mono">{shared}</span> notes shared</span></span><Stars value={rating} /></li>)}
          </ul>
        </section>
      )}
      {words && words.meanings.length > 0 && (
        <section aria-label="What the words mean">
          <h3 className="eyebrow text-ink-2!">What the words mean</h3>
          <Meanings meanings={words.meanings} className="mt-2" />
        </section>
      )}
    </div>
  );
}

/** Solid when it rests on notes he knows, dashed when it is only a guess. */
function Figure({ match: { percent, unsure } }: { match: Match }) {
  const label = `${percent} per cent match${unsure ? ", a guess" : ""}`;
  const figure = <span className="mono text-[1.625rem] font-medium">{percent}<span className="text-base">%</span></span>;
  if (unsure) return <span role="img" aria-label={label} className="grid size-28 shrink-0 place-items-center rounded-full border-[5px] border-dashed border-track text-ink-2">{figure}</span>;
  return <Ring part={percent / 100} node label={label} className="size-28">{figure}</Ring>;
}

function Reasons({ label, notes }: { label: string; notes: NoteReason[] }) {
  if (notes.length === 0) return null;
  return (
    <section aria-label={label}>
      <h3 className="eyebrow text-ink-2!">{label}</h3>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
        {notes.map((note) => (
          <li key={note.name} className="flex items-center gap-2">
            <NoteTile note={note} className="size-9 rounded-[10px]" picture="size-5" />
            <span className="text-sm"><span className="block font-medium">{note.name}</span>{note.average === null ? <span className="text-small text-ink-2">{note.said === 1 ? "You like it" : "Not for you"}</span> : <Stars value={Math.round(note.average * 10) / 10} />}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
