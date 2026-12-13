"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useOptimistic, useState } from "react";
import { Button } from "@/components/Button";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { fieldClass } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { SortableGroup } from "@/components/SortableGroup";
import { useToast } from "@/components/Toast";
import { createList, deleteList, renameList, reorderLists } from "@/server/actions/lists";
import type { ListItem } from "@/server/services/lists";

export function ListsManager({ lists, currentView }: { lists: ListItem[]; currentView: string }) {
  const toast = useToast();
  const router = useRouter();
  const userLists = lists.filter((l) => !l.isInbox);
  const [ordered, setOrder] = useOptimistic(userLists, (state, ids: number[]) =>
    ids.map((id) => state.find((l) => l.id === id)!).filter(Boolean),
  );
  const [newName, setNewName] = useState("");
  const [deleting, setDeleting] = useState<ListItem | null>(null);

  function reorder(ids: number[]) {
    startTransition(async () => {
      setOrder(ids);
      const result = await reorderLists(ids);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  async function add(event: React.FormEvent) {
    event.preventDefault();
    const result = await createList(newName);
    if (result.ok) setNewName("");
    else toast(result.error, { tone: "error" });
  }

  async function rename(list: ListItem, name: string) {
    if (name.trim() === list.name) return;
    const result = await renameList(list.id, name);
    if (!result.ok) toast(result.error, { tone: "error" });
  }

  async function confirmDelete() {
    if (!deleting) return;
    const list = deleting;
    setDeleting(null);
    const result = await deleteList(list.id);
    if (!result.ok) {
      toast(result.error, { tone: "error" });
      return;
    }
    if (currentView === String(list.id)) router.push("/tasks/inbox");
  }

  return (
    <div className="space-y-4">
      <form onSubmit={add} className="flex items-end gap-2">
        <label htmlFor="new-list" className="sr-only">New list</label>
        <input
          id="new-list"
          value={newName}
          maxLength={40}
          placeholder="New list"
          onChange={(e) => setNewName(e.target.value)}
          className={`${fieldClass} min-w-0 flex-1`}
        />
        <Button type="submit" variant="quiet" disabled={newName.trim() === ""}>
          Add list
        </Button>
      </form>

      <ListGroup>
        <ListRow title={<span className="text-ink-2">Inbox</span>} />
      </ListGroup>

      <SortableGroup
        items={ordered}
        label="Lists"
        reordering
        onReorder={reorder}
        nameOf={(list) => list.name}
        renderRow={(list, reorderControls) => (
          <ListRow
            as="div"
            title={
              <input
                aria-label={`Rename ${list.name}`}
                defaultValue={list.name}
                maxLength={40}
                onBlur={(e) => rename(list, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
                className="text-body min-h-11 w-full min-w-0 bg-transparent"
              />
            }
            trailing={
              <>
                {reorderControls}
                <IconButton
                  variant="plain"
                  label={`Delete ${list.name}`}
                  onClick={() => setDeleting(list)}
                  icon={<Trash2 aria-hidden strokeWidth={1.75} className="size-5 text-danger" />}
                />
              </>
            }
          />
        )}
      />

      <ConfirmSheet
        open={deleting !== null}
        title="Delete list"
        message={deleting ? `Delete ${deleting.name}? Its tasks move to the Inbox.` : ""}
        confirmLabel="Delete list"
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
