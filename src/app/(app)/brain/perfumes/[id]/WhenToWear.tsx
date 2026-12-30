"use client";

import { AskClaude } from "@/components/AskClaude";
import { Badge } from "@/components/Badge";
import { isWorn } from "@/lib/perfumes";
import { askWhenToWear, cancelWhenToWear } from "@/server/actions/perfumes";
import type { PerfumeView } from "@/server/services/perfumes";
import { ScentCard } from "../parts";

/** When it's at its best: Claude's words for what he owns or wants to try, else what its notes say. */
export function WhenToWear({ perfume: { shelf, wearAdvice, wearQuestion }, suits, queued, closed }: { perfume: PerfumeView; suits: string; queued: boolean; closed: string | null }) {
  const worn = isWorn(shelf);
  const advice = worn ? wearAdvice : "";
  return (
    <ScentCard title="When to wear it">
      <div className="flex flex-col items-start gap-2.5">
        <p className="wrap-anywhere">{advice || suits}</p>
        {advice && <Badge tone="good">Added by Claude</Badge>}
      </div>
      {worn && wearQuestion && (
        <div role="group" aria-label={`Claude asks about ${wearQuestion.tick}`} className="row flex flex-col gap-1 rounded-field p-3.5">
          <p className="font-medium">{wearQuestion.tick}?</p>
          <p className="wrap-anywhere">{wearQuestion.text}</p>
          <p className="text-small text-ink-2">Settle it with Claude in a chat</p>
        </div>
      )}
      {worn && <div className="mt-auto"><AskClaude label={advice ? "Ask Claude to look again" : "Ask Claude when to wear it"} queued={queued} closed={closed} onAsk={askWhenToWear} onCancel={cancelWhenToWear} /></div>}
    </ScentCard>
  );
}
