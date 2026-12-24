"use client";

import { Plus } from "lucide-react";
import { useParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { BRAIN_ICONS } from "@/components/brain-icons";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { ListGroup } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { useOpenKey } from "@/components/useSheetDialog";
import { BRAIN_WORDS, type BrainKind } from "@/lib/brain";
import type { getShelfView } from "@/server/queries";
import { NoteRow, ToLookAt } from "../Notes";
import { NoteSheet } from "../NoteSheet";

const EMPTY: Record<BrainKind, string> = {
  lesson: "What a trade, a review or a bad day taught you. One comes back on Today every so often.",
  idea: "Anything worth a second look. Claude can take one a step further.",
  memory: "Things you don’t want to forget.",
};

/** Ideas, lessons or memories, the latest first. On desktop the one that is open stands beside the list. */
export function ShelfScreen({ kind, items, waiting, children }: Awaited<ReturnType<typeof getShelfView>> & { children: ReactNode }) {
  const openId = Number(useParams<{ id?: string }>()?.id) || null;
  const [adding, setAdding] = useState(false);
  const key = useOpenKey(adding);
  const { many, add } = BRAIN_WORDS[kind];
  const none = items.length === 0 && waiting.length === 0;

  return (
    <div className="desk:grid desk:grid-cols-[22.5rem_minmax(0,1fr)] desk:items-start desk:gap-8">
      <div className={`flex flex-col gap-6 desk:sticky desk:top-8 desk:max-h-[calc(100dvh-4rem)] desk:gap-5 ${openId !== null ? "max-desk:hidden" : ""} ${none ? "desk:col-span-2" : ""}`}>
        <PageHeader
          title={many}
          back={{ href: "/brain", label: "Brain" }}
          backOnPhoneOnly
          eyebrow="Brain"
          actions={!none && <IconButton variant="primary" label={add} onClick={() => setAdding(true)} icon={<Plus aria-hidden strokeWidth={2} className="size-5" />} />}
        />
        {none ? (
          <EmptyState ring icon={BRAIN_ICONS[kind]} title={`No ${many.toLowerCase()} yet`} message={EMPTY[kind]}>
            <Button onClick={() => setAdding(true)}><Plus aria-hidden strokeWidth={2} className="size-4.5" />{add}</Button>
          </EmptyState>
        ) : (
          <div className="scroll-quiet flex min-h-0 flex-col gap-6 desk:-m-1 desk:overflow-y-auto desk:p-1">
            <ToLookAt waiting={waiting} />
            {items.length > 0 && (
              <Section label="All" title={`All ${many.toLowerCase()}`} aside={<span className="mono">{items.length}</span>}>
                <ListGroup label={many}>{items.map((item) => <NoteRow key={item.id} item={item} selected={item.id === openId} />)}</ListGroup>
              </Section>
            )}
          </div>
        )}
      </div>
      <div className="min-w-0">{children}</div>
      <NoteSheet key={key} open={adding} onClose={() => setAdding(false)} kind={kind} />
    </div>
  );
}
