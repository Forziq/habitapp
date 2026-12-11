"use client";

import { useRouter } from "next/navigation";
import { startTransition, useOptimistic, useState } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useToast } from "@/components/Toast";
import { createList, deleteList, renameList, reorderLists } from "@/server/actions/lists";
import type { ListItem } from "@/server/queries";

export function ListsManager({ lists, currentView }: { lists: ListItem[]; currentView: string }) {
  const toast = useToast();
  const router = useRouter();
  const userLists = lists.filter((l) => !l.isInbox);
  const [ordered, setOrder] = useOptimistic(userLists, (state, ids: number[]) =>
    ids.map((id) => state.find((l) => l.id === id)!).filter(Boolean),
  );
  const [newName, setNewName] = useState("");
  const [deleting, setDeleting] = useState<ListItem | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const ids = ordered.map((l) => l.id);
    const next = arrayMove(ids, ids.indexOf(Number(active.id)), ids.indexOf(Number(over.id)));
    startTransition(async () => {
      setOrder(next);
      const result = await reorderLists(next);
      if (!result.ok) toast(result.error);
    });
  }

  async function add(event: React.FormEvent) {
    event.preventDefault();
    const result = await createList(newName);
    if (result.ok) setNewName("");
    else toast(result.error);
  }

  async function rename(list: ListItem, name: string) {
    if (name.trim() === list.name) return;
    const result = await renameList(list.id, name);
    if (!result.ok) toast(result.error);
  }

  async function confirmDelete() {
    if (!deleting) return;
    const list = deleting;
    setDeleting(null);
    const result = await deleteList(list.id);
    if (!result.ok) {
      toast(result.error);
      return;
    }
    if (currentView === String(list.id)) router.push("/tasks/inbox");
  }

  return (
    <div className="space-y-4">
      <form onSubmit={add} className="flex gap-2">
        <label htmlFor="new-list" className="sr-only">New list</label>
        <input
          id="new-list"
          value={newName}
          maxLength={40}
          placeholder="New list"
          onChange={(e) => setNewName(e.target.value)}
          className="min-h-12 min-w-0 flex-1 rounded-xl border border-separator bg-background px-4"
        />
        <button
          type="submit"
          disabled={newName.trim() === ""}
          className="min-h-12 rounded-xl bg-accent px-5 font-semibold text-white disabled:opacity-50"
        >
          Add list
        </button>
      </form>

      <p className="min-h-12 content-center rounded-xl bg-background px-4 text-muted">Inbox</p>

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={ordered.map((l) => l.id)} strategy={verticalListSortingStrategy}>
          <ul className="space-y-2">
            {ordered.map((list) => (
              <SortableList key={list.id} list={list} onRename={rename} onDelete={() => setDeleting(list)} />
            ))}
          </ul>
        </SortableContext>
      </DndContext>

      <ConfirmDialog
        open={deleting !== null}
        title="Delete list"
        message={deleting ? `Delete ${deleting.name}? Its tasks move to the Inbox.` : ""}
        confirmLabel="Delete"
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

function SortableList({
  list,
  onRename,
  onDelete,
}: {
  list: ListItem;
  onRename: (list: ListItem, name: string) => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: list.id });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`flex items-center rounded-xl bg-background ${isDragging ? "relative z-10 shadow-lg" : ""}`}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        aria-label={`Reorder ${list.name}`}
        {...attributes}
        {...listeners}
        className="flex size-12 shrink-0 touch-none items-center justify-center text-muted"
      >
        <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden>
          <circle cx="9" cy="6" r="1.5" /><circle cx="15" cy="6" r="1.5" />
          <circle cx="9" cy="12" r="1.5" /><circle cx="15" cy="12" r="1.5" />
          <circle cx="9" cy="18" r="1.5" /><circle cx="15" cy="18" r="1.5" />
        </svg>
      </button>
      <input
        aria-label={`Rename ${list.name}`}
        defaultValue={list.name}
        maxLength={40}
        onBlur={(e) => onRename(list, e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        className="min-h-12 min-w-0 flex-1 bg-transparent px-2"
      />
      <button type="button" aria-label={`Delete ${list.name}`} onClick={onDelete} className="min-h-12 rounded-lg px-4 text-danger">
        Delete
      </button>
    </li>
  );
}
