"use client";

import type { ReactNode } from "react";
import { AskClaude } from "@/components/AskClaude";
import { Badge } from "@/components/Badge";
import { FACT_LABELS, PHASES, type Fact } from "@/lib/perfumes";
import { askClaude, cancelClaude } from "@/server/actions/perfumes";
import type { PerfumeView } from "@/server/services/perfumes";
import { ScentCard } from "../parts";

const SOURCES = { scentverdict: "ScentVerdict", scento: "Scento" };

/** The facts, who they are from, and Claude's part in them. */
export function Details({ perfume }: { perfume: PerfumeView }) {
  const { id, house, strength, year, perfumer, family, notes, source, factsBy, queued, closed, look, vault } = perfume;
  const total = PHASES.reduce((sum, phase) => sum + notes[phase].length, 0);
  const rows: [string, ReactNode][] = [["House", house], ["Strength", strength], ["Came out", year && <span className="mono">{year}</span>], ["Perfumer", perfumer], ["Family", family], ["Notes", total > 0 && <span className="mono">{total}</span>], ["From", source && SOURCES[source]]];
  const filled = Object.entries(factsBy).filter(([fact, who]) => who.by === "claude" && (fact !== "number" || vault)).map(([fact, who]) => ({ fact: fact as Fact, source: who.source }));
  const blank = !look && !vault;
  return (
    <ScentCard title="Details">
      <dl className="flex flex-col divide-y divide-line">
        {rows.filter(([, value]) => value).map(([name, value]) => <div key={name} className="flex min-h-10 items-center justify-between gap-4 py-1"><dt className="text-ink-2">{name}</dt><dd className="text-right font-medium wrap-anywhere">{value}</dd></div>)}
      </dl>
      {filled.length > 0 && (
        <div className="flex flex-col items-start gap-1.5">
          <Badge tone="good">Added by Claude</Badge>
          <ul className="text-small text-ink-2">{filled.map(({ fact, source: from }) => <li key={fact} className="wrap-anywhere">{FACT_LABELS[fact]}{from && `, from ${from}`}</li>)}</ul>
        </div>
      )}
      <div className="mt-auto">
        <AskClaude label={total === 0 ? "Ask Claude to fill it in" : blank ? "Ask Claude to colour its bottle" : "Not right? Ask Claude to redo it"} queued={queued} closed={closed} job={null} onAsk={() => askClaude(id)} onCancel={() => cancelClaude(id)} />
      </div>
    </ScentCard>
  );
}
