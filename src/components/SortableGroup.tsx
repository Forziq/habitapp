"use client";

import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, GripVertical } from "lucide-react";
import { useId, useRef, type CSSProperties, type KeyboardEventHandler, type ReactNode } from "react";
import { IconButton } from "./IconButton";
import { ListGroup } from "./ListGroup";

type Props<T extends { id: number }> = {
  items: T[];
  label?: string;
  /** Called with the new order of ids, after a drag or a Move up/down tap. */
  onReorder: (ids: number[]) => void;
  /** Shows Move up/down buttons on every row, no gesture needed. */
  reordering: boolean;
  nameOf: (item: T) => string;
  /** Returns a ListRow with `as="div"`. Put `reorderControls` in its trailing slot, and `handle` in the leading one if the rows have handles. */
  renderRow: (item: T, reorderControls: ReactNode, handle: ReactNode) => ReactNode;
};

/**
 * A ListGroup whose rows reorder by long-press drag (touch) or drag (mouse), by their handle
 * and the arrow keys, and by Move up/down buttons (the screen reader route) while `reordering` is on.
 */
export function SortableGroup<T extends { id: number }>({ items, label, onReorder, reordering, nameOf, renderRow }: Props<T>) {
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 400, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const dndId = useId();
  const list = useRef<HTMLUListElement>(null);
  const ids = items.map((item) => item.id);

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    if (list.current) list.current.dataset.dropped = "";
    onReorder(arrayMove(ids, ids.indexOf(Number(active.id)), ids.indexOf(Number(over.id))));
  }

  const controls = (item: T, index: number) =>
    reordering ? (
      <>
        <IconButton
          label={`Move ${nameOf(item)} up`}
          disabled={index === 0}
          onClick={() => onReorder(arrayMove(ids, index, index - 1))}
          icon={<ArrowUp aria-hidden strokeWidth={1.8} className="size-5" />}
        />
        <IconButton
          label={`Move ${nameOf(item)} down`}
          disabled={index === ids.length - 1}
          onClick={() => onReorder(arrayMove(ids, index, index + 1))}
          icon={<ArrowDown aria-hidden strokeWidth={1.8} className="size-5" />}
        />
      </>
    ) : null;

  return (
    <DndContext id={dndId} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ListGroup label={label} ref={list}>
          {items.map((item, index) => (
            <SortableItem key={item.id} id={item.id} name={nameOf(item)}>
              {(handle) => renderRow(item, controls(item, index), handle)}
            </SortableItem>
          ))}
        </ListGroup>
      </SortableContext>
    </DndContext>
  );
}

function SortableItem({ id, name, children }: { id: number; name: string; children: (handle: ReactNode) => ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });
  const { onKeyDown, ...pointerListeners } = listeners ?? {};
  const style: CSSProperties = {
    transform: `${CSS.Translate.toString(transform) ?? ""}${isDragging ? " scale(1.02)" : ""}` || undefined,
    transition,
  };
  const handle = (
    <button
      type="button"
      ref={setActivatorNodeRef}
      {...attributes}
      onKeyDown={onKeyDown as KeyboardEventHandler}
      aria-label={`Reorder ${name}`}
      className="-mx-2 flex size-11 cursor-grab items-center justify-center rounded-field text-ink-3"
    >
      <GripVertical aria-hidden strokeWidth={1.8} className="size-5" />
    </button>
  );
  return (
    <li
      ref={setNodeRef}
      style={style}
      {...pointerListeners}
      className={`select-none border-t border-line first:border-t-0 [-webkit-touch-callout:none] ${isDragging ? "relative z-10 rounded-field bg-surface shadow-menu" : ""}`}
    >
      {children(handle)}
    </li>
  );
}
