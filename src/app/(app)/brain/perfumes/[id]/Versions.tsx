"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/Button";
import { useToast } from "@/components/Toast";
import type { NoteRef } from "@/lib/perfume-notes";
import { bottleOf, vaultLook, type BottleData } from "@/lib/perfume-shapes";
import { compareNotes } from "@/lib/perfume-taste";
import { perfumeHref, perfumeTitle, PHASES, SHELF_LABELS, type NotesByPhase, type VaultFound } from "@/lib/perfumes";
import { addVersion } from "@/server/actions/perfumes";
import type { PerfumeView } from "@/server/services/perfumes";
import { Bottle } from "../Bottle";
import { NoteTile, ScentCard, Stars } from "../parts";

type Version = PerfumeView & { beside: BottleData | null };
const NO_NOTES: NotesByPhase = { top: [], heart: [], base: [] };
const lineOf = ({ vault, intense }: { vault: boolean; intense: boolean }) => (intense ? "Intense" : vault ? "Usual" : "Original");

/** An original and Essence Vault's two lines of it: the strongest first and chosen, and how its notes differ from this one's. */
export function Versions({ perfume, versions, toAdd, beside }: { perfume: PerfumeView; versions: Version[]; /** Found by the look-up, not on his shelves. */ toAdd: VaultFound[]; /** The original's bottle, for the ones not added yet. */ beside: BottleData | null }) {
  const toast = useToast();
  const [chosen, choose] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const heading = perfume.vault ? "Its other versions" : "Essence Vault versions";
  const choices = [
    ...versions.map((version) => ({ key: `own-${version.id}`, line: lineOf(version), strength: version.strength, intense: version.intense, version, found: null })),
    ...toAdd.map((found) => ({ key: found.externalId, line: lineOf({ vault: true, intense: found.intense }), strength: found.strength, intense: found.intense, version: null, found })),
  ].sort((a, b) => Number(b.intense) - Number(a.intense));
  const other = choices.find(({ key }) => key === chosen) ?? choices[0];
  const compared = other.version && PHASES.some((phase) => other.version.notes[phase].length > 0) ? compareNotes(perfume.notes, other.version.notes) : null;

  async function put(found: VaultFound) {
    setAdding(true);
    const result = await addVersion(perfume.id, found.externalId).catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Try again." }));
    setAdding(false);
    if (!result.ok) return toast(result.error, { tone: "error" });
    choose(`own-${result.data}`);
    toast("It’s on To try");
  }

  return (
    <ScentCard title={heading}>
      <div role="group" aria-label="Compare with" className="grid auto-cols-fr grid-flow-col gap-2">
        {choices.map(({ key, line, strength, version, found }) => (
          <button key={key} type="button" aria-pressed={key === other.key} onClick={() => choose(key)} className={`flex min-w-0 flex-col items-center rounded-2xl px-1.5 pb-3 pt-1 text-center ${key === other.key ? "bg-row inset-ring-[1.5px] inset-ring-accent" : ""}`}>
            {version ? <Bottle bottle={bottleOf(version)} beside={version.beside} shelf={version.shelf} className="w-23" /> : <Bottle bottle={{ shape: "sample", look: vaultLook(found.number, found.intense), notes: NO_NOTES }} beside={beside} className="w-23" />}
            <span className="mt-1 font-medium">{line}</span>
            <span className="text-small text-ink-2">{strength}</span>
            {version?.rating && version.shelf !== "try" ? <Stars value={version.rating} /> : <span className="text-small text-ink-2">{version ? SHELF_LABELS[version.shelf] : "Not yours yet"}</span>}
          </button>
        ))}
      </div>
      {compared && (
        <>
          <Notes label="In both" notes={compared.both} />
          <Notes label="Only in this one" notes={compared.mine} />
          <Notes label={other.line === "Original" ? "Only in the original" : `Only in the ${other.line.toLowerCase()} one`} notes={compared.other} />
        </>
      )}
      {other.version ? (
        <Button variant="quiet" href={perfumeHref(other.version.id)} className="mt-auto whitespace-normal!">Open {other.version.title}</Button>
      ) : (
        <Button variant="quiet" className="mt-auto whitespace-normal!" working={adding} onClick={() => void put(other.found)}><Plus aria-hidden strokeWidth={2} className="size-4.5" />{adding ? "Adding…" : `Put ${perfumeTitle(other.found)} on To try`}</Button>
      )}
    </ScentCard>
  );
}

function Notes({ label, notes }: { label: string; notes: NoteRef[] }) {
  if (notes.length === 0) return null;
  return (
    <div>
      <h3 className="eyebrow text-ink-2!">{label} <span className="mono">{notes.length}</span></h3>
      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1.5">
        {notes.map((note) => <li key={note.name} className="inline-flex items-center gap-1.5 text-sm"><NoteTile note={note} className="size-7 rounded-lg" picture="size-4.5" />{note.name}</li>)}
      </ul>
    </div>
  );
}
