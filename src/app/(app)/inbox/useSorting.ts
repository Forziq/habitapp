"use client";

import { startTransition, useOptimistic } from "react";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { DESTINATION_LABELS, type InboxDestination } from "@/lib/capture";
import { restoreInboxItem, sortInboxItem } from "@/server/actions/capture";
import type { InboxItemView } from "@/server/services/inbox";

const NONE: ReadonlySet<number> = new Set();

/** Sends notes off to where they belong. Each leaves the list at once, and a deleted one can come back. */
export function useSorting(items: InboxItemView[]) {
  const toast = useToast();
  const [hidden, hide] = useOptimistic(NONE, (ids, id: number) => new Set(ids).add(id));

  function sort(item: InboxItemView, destination: InboxDestination) {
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

  return { shown: items.filter((item) => !hidden.has(item.id)), sort };
}
