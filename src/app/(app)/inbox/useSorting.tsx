"use client";

import { startTransition, useOptimistic, useState, type ReactNode } from "react";
import { pressField } from "@/components/shell/press";
import { BRAIN_ICONS } from "@/components/brain-icons";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { useOpenKey } from "@/components/useSheetDialog";
import { BRAIN_KINDS, BRAIN_WORDS, type BrainKind } from "@/lib/brain";
import { DESTINATION_LABELS, type InboxDestination } from "@/lib/capture";
import { addPerson } from "@/server/actions/people";
import { restoreInboxItem, sortInboxItem } from "@/server/actions/capture";
import type { InboxItemView } from "@/server/services/inbox";
import { PersonPicker } from "../brain/people/PersonPicker";

const NONE: ReadonlySet<number> = new Set();

/** Sends notes off to where they belong. Each leaves the list at once, and a deleted one can come back. picker: asks who a note is about or what it is for Brain, and goes on the page. */
export function useSorting(items: InboxItemView[]): { shown: InboxItemView[]; sort: (item: InboxItemView, destination: InboxDestination) => void; picker: ReactNode } {
  const toast = useToast();
  const [hidden, hide] = useOptimistic(NONE, (ids, id: number) => new Set(ids).add(id));

  const [asking, setAsking] = useState<InboxItemView | null>(null);
  const pickerKey = useOpenKey(asking !== null);
  const [keeping, setKeeping] = useState<InboxItemView | null>(null);

  function sortToPerson(item: InboxItemView, person: { id: number | null; name: string }) {
    setAsking(null);
    pressField();
    startTransition(async () => {
      hide(item.id);
      const added = person.id === null ? await addPerson({ name: person.name }) : { ok: true as const, data: person.id };
      const result = added.ok ? await sortInboxItem(item.id, "person", { personId: added.data }) : added;
      if (result.ok) toast(`Added to ${person.name}`);
      else toast(result.error, { tone: "error" });
    });
  }

  function sortToBrain(item: InboxItemView, brainKind: BrainKind) {
    setKeeping(null);
    pressField();
    startTransition(async () => {
      hide(item.id);
      const result = await sortInboxItem(item.id, "brain", { brainKind });
      if (result.ok) toast(`Added to ${BRAIN_WORDS[brainKind].many}`);
      else toast(result.error, { tone: "error" });
    });
  }

  function sort(item: InboxItemView, destination: InboxDestination) {
    if (destination === "person") return setAsking(item);
    if (destination === "brain") return setKeeping(item);
    if (destination !== "deleted") pressField();
    startTransition(async () => {
      hide(item.id);
      const result = await sortInboxItem(item.id, destination);
      if (!result.ok) return toast(result.error, { tone: "error" });
      if (destination === "deleted") {
        toast("Deleted", {
          action: {
            label: "Undo",
            onClick: async () => {
              const undone = await restoreInboxItem(item.id);
              if (!undone.ok) toast(undone.error, { tone: "error" });
            },
          },
        });
      } else if (destination === "task") toast(`Added task “${result.data.taskTitle}”`);
      else toast(`Kept as ${DESTINATION_LABELS[destination].toLowerCase()}`);
    });
  }

  return {
    shown: items.filter((item) => !hidden.has(item.id)),
    sort,
    picker: (
      <>
        <PersonPicker key={pickerKey} open={asking !== null} note={asking?.text ?? ""} onClose={() => setAsking(null)} onPick={(person) => asking && sortToPerson(asking, person)} />
        <KindPicker open={keeping !== null} note={keeping?.text ?? ""} onClose={() => setKeeping(null)} onPick={(kind) => keeping && sortToBrain(keeping, kind)} />
      </>
    ),
  };
}

const HINTS: Record<BrainKind, string> = { idea: "Worth a second look", lesson: "Something you learned", memory: "Something to remember" };

/** Which of Brain's shelves a note goes on. */
function KindPicker({ open, note, onClose, onPick }: { open: boolean; note: string; onClose: () => void; onPick: (kind: BrainKind) => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="What is it?" intro={<span className="line-clamp-2 wrap-anywhere">{note}</span>}>
      <ListGroup label="Kind">
        {BRAIN_KINDS.map((kind) => {
          const Icon = BRAIN_ICONS[kind];
          return <ListRow key={kind} leading={<span className="grid size-10 place-items-center rounded-field bg-row text-ink-2"><Icon aria-hidden strokeWidth={1.8} className="size-5" /></span>} title={BRAIN_WORDS[kind].one} subtitle={HINTS[kind]} onClick={() => onPick(kind)} />;
        })}
      </ListGroup>
    </Sheet>
  );
}
