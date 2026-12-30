"use client";

import { Plus } from "lucide-react";
import { useOptimistic, useState, type FormEvent, type KeyboardEvent } from "react";
import { Button } from "@/components/Button";
import { Chip, chipClass } from "@/components/Chip";
import { fieldClass } from "@/components/Field";
import { CHIP_MAX, toggled } from "@/lib/perfumes";
import { updatePerfume } from "@/server/actions/perfumes";
import type { PerfumePatch, PerfumeView } from "@/server/services/perfumes";
import { ScentCard } from "../parts";
import { useSave } from "./useSave";

type Said = Pick<PerfumeView, "feel" | "wear" | "wearByClaude" | "buyAgain">;

/** Quick taps on how it was and when he'd wear it, his own ones too. All of them optional. */
export function OnYou({ perfume: { id, shelf, feel, wear, wearByClaude, buyAgain }, chips }: { perfume: PerfumeView; /** Every tap there is. */ chips: { feel: string[]; wear: string[] } }) {
  const save = useSave();
  const [said, show] = useOptimistic<Said, Partial<Said>>({ feel, wear, wearByClaude, buyAgain }, (now, change) => ({ ...now, ...change }));
  const change = (patch: Partial<Omit<Said, "wearByClaude">>, seen: Partial<Said> = {}) => save(() => show({ ...patch, ...seen }), () => updatePerfume(id, patch as PerfumePatch));
  /** Claude's become his with the first press, and go with the second. */
  const pressWear = (one: string) => change({ wear: toggled(said.wear, one) }, { wearByClaude: said.wearByClaude.filter((other) => other !== one) });
  /** One that is there already is ticked, however he writes it. */
  function add(kind: "feel" | "wear", name: string) {
    const one = [...chips[kind], ...said[kind]].find((other) => other.toLowerCase() === name.toLowerCase()) ?? name.charAt(0).toUpperCase() + name.slice(1);
    if (said[kind].includes(one)) return;
    if (kind === "wear") pressWear(one);
    else change({ feel: [...said.feel, one] });
  }
  const all = (kind: "feel" | "wear") => [...new Set([...chips[kind], ...said[kind]])];

  return (
    <ScentCard title="On you">
      {shelf !== "try" && (
        <Taps label="How it was">
          {all("feel").map((one) => <Chip key={one} selected={said.feel.includes(one)} onClick={() => change({ feel: toggled(said.feel, one) })}>{one}</Chip>)}
          <AddOwn label="Your own for how it was" onAdd={(name) => add("feel", name)} />
        </Taps>
      )}
      <Taps label="When you’d wear it" shown note={said.wearByClaude.length > 0 ? "The dashed ones are Claude’s. Tap one to keep it, twice to take it off." : undefined}>
        {all("wear").map((one) => <Chip key={one} selected={said.wear.includes(one)} suggested={said.wearByClaude.includes(one)} onClick={() => pressWear(one)}>{one}</Chip>)}
        <AddOwn label="Your own for when you’d wear it" onAdd={(name) => add("wear", name)} />
      </Taps>
      {shelf === "owned" && (
        <Taps label="Would you buy it again?" shown>
          {([["Yes", true], ["No", false]] as const).map(([word, value]) => <Chip key={word} selected={said.buyAgain === value} onClick={() => change({ buyAgain: said.buyAgain === value ? null : value })}>{word}</Chip>)}
        </Taps>
      )}
    </ScentCard>
  );
}

function Taps({ label, shown = false, note, children }: { label: string; shown?: boolean; note?: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label}>
      {shown && <p aria-hidden className="eyebrow mb-2.5 text-ink-2!">{label}</p>}
      <div className="flex flex-wrap gap-2">{children}</div>
      {note && <p className="text-small mt-2.5 text-pretty text-ink-2">{note}</p>}
    </div>
  );
}

/** A tap that isn't there yet. Once a perfume has it, every perfume offers it. */
function AddOwn({ label, onAdd }: { label: string; onAdd: (name: string) => void }) {
  const [open, setOpen] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name") ?? "").replace(/\s+/g, " ").trim();
    setOpen(false);
    if (name) onAdd(name);
  }
  const leave = (event: KeyboardEvent) => {
    if (event.key === "Escape") setOpen(false);
  };

  if (!open) return <button type="button" aria-label={label} onClick={() => setOpen(true)} className={chipClass(false)}><Plus aria-hidden strokeWidth={2} className="size-4" />Your own</button>;
  return (
    <form onSubmit={submit} className="flex w-full gap-2">
      <input autoFocus name="name" aria-label={label} maxLength={CHIP_MAX} autoComplete="off" enterKeyHint="done" placeholder="A word or two" onKeyDown={leave} className={`${fieldClass} min-h-11! min-w-0 flex-1`} />
      <Button type="submit" variant="quiet" size="small" className="min-h-11!">Add</Button>
    </form>
  );
}
