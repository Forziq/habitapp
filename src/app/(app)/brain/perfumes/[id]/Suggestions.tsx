"use client";

import { ChevronRight, Sparkles } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { useToast } from "@/components/Toast";
import { SHAPES, bottleOf } from "@/lib/perfume-shapes";
import { FACT_LABELS, type PerfumeLook, type ShapeName } from "@/lib/perfumes";
import { answerChanges, sawMissingShape } from "@/server/actions/perfumes";
import type { ChangeView, PerfumeView } from "@/server/services/perfumes";
import { Bottle } from "../Bottle";

/** Says once that the library has no bottle like this one's. The task is on his LifeOS list. */
export function MissingShape({ perfume: { id, title, wantedShape, wantedShapeSeen } }: { perfume: PerfumeView }) {
  const [closed, setClosed] = useState(false);
  if (!wantedShape || wantedShapeSeen || closed) return null;
  const shape = wantedShape.replace(/\s*bottle$/i, "");
  return (
    <Card as="section" aria-label="New shape needed" className="flex flex-wrap items-center gap-3.5 p-5">
      <span aria-hidden className="grid size-11.5 shrink-0 place-items-center rounded-button border border-dashed border-ink-3"><Sparkles strokeWidth={1.8} className="size-5" /></span>
      <div className="min-w-0 flex-[1_1_12.5rem]">
        <p className="font-medium">No {shape} bottle in the library yet</p>
        <p className="text-small text-ink-2">Claude used the nearest shape and added “Draw a {shape} bottle for {title}” to your tasks</p>
      </div>
      <Button variant="quiet" onClick={() => { setClosed(true); void sawMissingShape(id); }}>OK</Button>
    </Card>
  );
}

const inWords = (value: unknown): ReactNode => (Array.isArray(value) ? value.join(", ") : typeof value === "number" ? <span className="mono">{value}</span> : String(value ?? "Nothing"));

/** What a redo would change. Nothing does until he says so. */
export function Suggestions({ perfume }: { perfume: PerfumeView }) {
  const toast = useToast();
  const [busy, setBusy] = useState<number | "all" | null>(null);
  const { id, changes } = perfume;
  if (changes.length === 0) return null;

  async function answer(which: number | "all", replace: boolean, said: string) {
    setBusy(which);
    const result = await answerChanges(id, which, replace).catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Try again." }));
    setBusy(null);
    toast(result.ok ? said : result.error, result.ok ? undefined : { tone: "error" });
  }

  return (
    <Card as="section" aria-label="Claude suggests" className="glass-strong p-5 desk:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3.5">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold tracking-tight">Claude would change <span className="mono">{changes.length}</span> {changes.length === 1 ? "thing" : "things"}</h2>
          <p className="text-small mt-0.5 text-ink-2">Nothing changes until you say so</p>
        </div>
        <Button working={busy === "all"} disabled={busy !== null} onClick={() => void answer("all", true, "All replaced")}>Replace all</Button>
      </div>
      <ul className="mt-3 divide-y divide-line border-t border-line">
        {changes.map((change) => (
          <li key={change.id} className="grid grid-cols-2 items-center gap-x-4 gap-y-1.5 py-3 desk:grid-cols-[7.5rem_minmax(0,1fr)_minmax(0,1fr)_auto] ">
            <p className="col-span-full font-medium desk:col-span-1">{FACT_LABELS[change.field]}</p>
            <Before change={change} perfume={perfume} />
            <After change={change} perfume={perfume} />
            <div className="col-span-full flex gap-2 desk:col-span-1">
              <Button variant="quiet" size="small" disabled={busy !== null} onClick={() => void answer(change.id, false, `${FACT_LABELS[change.field]} kept`)}>Keep mine</Button>
              <Button variant="quiet" size="small" disabled={busy !== null} onClick={() => void answer(change.id, true, `${FACT_LABELS[change.field]} replaced`)}>Replace</Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

type SideProps = { change: ChangeView; perfume: PerfumeView };
/** Bottles are shown, everything else is said. */
const asBottle = ({ field }: ChangeView, value: unknown, perfume: PerfumeView) =>
  field === "look" ? <Bottle bottle={bottleOf({ ...perfume, look: value as PerfumeLook })} className="w-20" /> : field === "shape" ? <span className="inline-flex items-center gap-2"><Bottle bottle={bottleOf({ ...perfume, shape: value as ShapeName })} className="w-20" />{SHAPES[value as ShapeName].name}</span> : null;

const Before = ({ change, perfume }: SideProps) => {
  const bottle = asBottle(change, change.before, perfume);
  return <div className="text-ink-2 wrap-anywhere"><span className="sr-only">Now: </span>{bottle ?? <span className="line-through decoration-1">{inWords(change.before)}</span>}</div>;
};

const After = ({ change, perfume }: SideProps) => (
  <div className="flex min-w-0 items-center gap-1 font-medium">
    <ChevronRight aria-hidden strokeWidth={1.8} className="size-4 shrink-0" />
    <span className="min-w-0 wrap-anywhere"><span className="sr-only">Claude found: </span>{asBottle(change, change.after, perfume) ?? inWords(change.after)}{change.source && <span className="text-small block font-normal text-ink-2">From {change.source}</span>}</span>
  </div>
);
