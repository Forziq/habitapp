"use client";

import { useOptimistic } from "react";
import { Chip } from "@/components/Chip";
import { FEELS, toggled, WEARS } from "@/lib/perfumes";
import { updatePerfume } from "@/server/actions/perfumes";
import type { PerfumePatch, PerfumeView } from "@/server/services/perfumes";
import { ScentCard } from "../parts";
import { useSave } from "./useSave";

type Said = Pick<PerfumeView, "feel" | "wear" | "buyAgain">;

/** Quick taps on how it was. All of them optional. */
export function OnYou({ perfume: { id, shelf, feel, wear, buyAgain } }: { perfume: PerfumeView }) {
  const save = useSave();
  const [said, show] = useOptimistic<Said, Partial<Said>>({ feel, wear, buyAgain }, (now, change) => ({ ...now, ...change }));
  const change = (patch: Partial<Said>) => save(() => show(patch), () => updatePerfume(id, patch as PerfumePatch));
  return (
    <ScentCard title="On you">
      <Taps label="How it was">{FEELS.map((one) => <Chip key={one} selected={said.feel.includes(one)} onClick={() => change({ feel: toggled(said.feel, one) })}>{one}</Chip>)}</Taps>
      <Taps label="When you’d wear it" shown>{WEARS.map((one) => <Chip key={one} selected={said.wear.includes(one)} onClick={() => change({ wear: toggled(said.wear, one) })}>{one}</Chip>)}</Taps>
      {shelf === "owned" && (
        <Taps label="Would you buy it again?" shown>
          {([["Yes", true], ["No", false]] as const).map(([word, value]) => <Chip key={word} selected={said.buyAgain === value} onClick={() => change({ buyAgain: said.buyAgain === value ? null : value })}>{word}</Chip>)}
        </Taps>
      )}
    </ScentCard>
  );
}

function Taps({ label, shown = false, children }: { label: string; shown?: boolean; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label}>
      {shown && <p aria-hidden className="eyebrow mb-2.5 text-ink-2!">{label}</p>}
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}
