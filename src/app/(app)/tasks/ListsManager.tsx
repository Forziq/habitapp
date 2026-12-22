"use client";

import { arrayMove } from "@dnd-kit/sortable";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useOptimistic, useState } from "react";
import { buttonClass } from "@/components/Button";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { fieldClass } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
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

  const ids = ordered.map((list) => list.id);
  const swap = (from: number, to: number) => reorder(arrayMove(ids, from, to));

  return (
    <div className="flex flex-col gap-2.5">
      <ul aria-label="Lists" className="flex flex-col gap-2.5">
        {ordered.map((list, index) => (
          <li key={list.id} className="flex gap-2">
            <input
              aria-label={`Rename ${list.name}`}
              defaultValue={list.name}
              maxLength={40}
              onBlur={(e) => rename(list, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
              className={`${fieldClass} min-w-0 flex-1`}
            />
            <IconButton className="size-12! w-11!" label={`Move ${list.name} up`} disabled={index === 0} onClick={() => swap(index, index - 1)} icon={<ArrowUp aria-hidden strokeWidth={1.8} className="size-4.5" />} />
            <IconButton className="size-12! w-11!" label={`Move ${list.name} down`} disabled={index === ordered.length - 1} onClick={() => swap(index, index + 1)} icon={<ArrowDown aria-hidden strokeWidth={1.8} className="size-4.5" />} />
            <IconButton className="size-12! w-11!" label={`Delete ${list.name}`} onClick={() => setDeleting(list)} icon={<Trash2 aria-hidden strokeWidth={1.8} className="size-4.5" />} />
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex gap-2">
        <label htmlFor="new-list" className="sr-only">New list</label>
        <input id="new-list" value={newName} maxLength={40} placeholder="New list…" onChange={(e) => setNewName(e.target.value)} className={`${fieldClass} min-w-0 flex-1`} />
        <button type="submit" aria-label="Add list" disabled={newName.trim() === ""} className={`${buttonClass("quiet")} w-11 px-0!`}>
          <Plus aria-hidden strokeWidth={1.8} className="size-5" />
        </button>
      </form>

      <ConfirmSheet
        open={deleting !== null}
        title={`Delete ${deleting?.name}?`}
        message="Its tasks move to the Inbox. Nothing else is lost."
        confirmLabel="Delete list"
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
