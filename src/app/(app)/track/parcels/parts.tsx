"use client";

import { useEffect } from "react";
import { STAGES, stageOf } from "@/lib/parcels";
import { checkParcels } from "@/server/actions/parcels";
import type { ParcelView } from "@/server/services/parcels";

/** How far along a parcel is: four stops on a line. */
export function StageLine({ parcel }: { parcel: ParcelView }) {
  const stage = stageOf(parcel);
  return (
    <div role="img" aria-label={`${STAGES[stage]}, step ${stage + 1} of ${STAGES.length}`} className="flex items-center">
      {STAGES.map((name, index) => (
        <span key={name} className={`flex items-center ${index > 0 ? "flex-1" : ""}`}>
          {index > 0 && <span className={`h-0.5 flex-1 ${index <= stage ? "bg-ink" : "bg-track"}`} />}
          <span className={`size-3 shrink-0 rounded-full ${index < stage ? "bg-ink" : index === stage ? "bg-ink ring-4 ring-track" : "border-2 border-node"}`} />
        </span>
      ))}
    </div>
  );
}

/** Days are figures, "Today" is a word. */
export const whenFace = (when: string): string => (/\d/.test(when) ? "mono" : "");

const LOOK_MS = 16_000;
const LOOKS = 5;

/** Looks again a few times while one that was just added has no news yet. */
export function useFirstNews(parcels: ParcelView[], on: boolean) {
  const waiting = on && parcels.some((one) => one.tracking === "on" && one.checkedAt === null);
  useEffect(() => {
    if (!waiting) return;
    let left = LOOKS;
    const timer = setInterval(() => {
      if (left-- === 0) return clearInterval(timer);
      void checkParcels();
    }, LOOK_MS);
    return () => clearInterval(timer);
  }, [waiting]);
}
