"use client";

import { Check, SwatchBook } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { SmallPage } from "@/components/scene/SmallPage";
import { useOpenKey } from "@/components/useSheetDialog";
import { mediaHref } from "@/lib/media";
import type { NewBackground } from "@/server/queries";
import { AgainSheet, useAnswer } from "../../Background";

/** "Rain, spray", as Claude named it. */
function inTheAir({ scene }: NewBackground): string {
  const words = scene?.details.map(({ what }) => what).filter(Boolean).join(", ");
  return words ? words[0].toUpperCase() + words.slice(1) : "Only its colours";
}

/** What Claude drew last, each as a small picture of its page. The next six come once all of these have an answer. */
export function NewBackgrounds({ items, queued }: { items: NewBackground[]; queued: number }) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="New backgrounds" back={{ href: "/brain/media", label: "Media" }} beside={items.length > 0 && <Badge tone="good">Added by Claude</Badge>} />
      {items.length === 0 ? (
        <EmptyState icon={SwatchBook} title={queued > 0 ? "All looked at" : "No new backgrounds"} message={queued > 0 ? <>The next <span className="mono">{queued}</span> {queued === 1 ? "is" : "are"} queued for Claude. Say “do all AI tasks”.</> : undefined}>
          <Button href="/brain/media" variant="quiet">Back to Media</Button>
        </EmptyState>
      ) : (
        <ul aria-label="New backgrounds" className="glass grid grid-cols-1 rounded-panel max-desk:divide-y max-desk:divide-line desk:grid-cols-2 desk:p-2">
          {items.map((one) => <NewOne key={one.item.id} one={one} />)}
        </ul>
      )}
    </div>
  );
}

function NewOne({ one }: { one: NewBackground }) {
  const { item, ground, scene } = one;
  const { working, answer } = useAnswer(item.id, "drawn");
  const [asking, setAsking] = useState(false);
  const key = useOpenKey(asking);
  return (
    <li>
      <div role="group" aria-label={item.title} className="flex h-full gap-3.5 p-3.5 desk:gap-6 desk:p-5">
        <div className="relative shrink-0 self-start">
          <SmallPage item={item} ground={ground} scene={scene} />
          <Link href={mediaHref(item)} aria-label={`Open ${item.title}`} className="absolute inset-0 rounded-field" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="line-clamp-3 pt-1 font-medium wrap-anywhere desk:text-lg">{item.title}</h2>
          <p className="text-small mt-0.5 line-clamp-2 text-ink-2">{inTheAir(one)}</p>
          <div className="mt-auto flex flex-col items-start gap-1 pt-3">
            <Button variant="quiet" size="small" working={working} onClick={() => answer("keep")} className="self-stretch desk:min-w-40 desk:self-start">{working ? "Saving…" : <><Check aria-hidden strokeWidth={2} className="size-4" />Keep</>}</Button>
            <Button variant="ghost" size="small" disabled={working} onClick={() => setAsking(true)} className="-ml-3.5">Try again</Button>
            {scene && <Button variant="ghost" size="small" disabled={working} onClick={() => answer("none")} className="-ml-3.5">Just the gradient</Button>}
          </div>
        </div>
      </div>
      <AgainSheet key={key} open={asking} mediaId={item.id} title={item.title} onClose={() => setAsking(false)} />
    </li>
  );
}
