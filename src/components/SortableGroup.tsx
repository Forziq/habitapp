"use client";

import { ArrowDown, ArrowUp, ArrowUpDown, GripVertical } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import {
  DndContext,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Button } from "./Button";
import { IconButton } from "./IconButton";
import { ListGroup } from "./ListGroup";

type Props<T extends { id: number }> = {
  items: T[];
  label?: string;
  /** Called with the new order of ids, after a drag or a Move up/down tap. */
  onReorder: (ids: number[]) => void;
  /** Shows Move up/down buttons and a grip on every row, no gesture needed. */
  reordering: boolean;
  nameOf: (item: T) => string;
  /** Returns a ListRow with `as="div"`. Put `reorderControls` in its trailing slot. */
  renderRow: (item: T, reorderControls: ReactNode) => ReactNode;
};

/**
 * A ListGroup whose rows reorder by long-press drag (touch) or drag (mouse), and
 * by Move up/down buttons (the keyboard and screen reader route) while `reordering` is on.
 */
export function SortableGroup<T extends { id: number }>({ items, label, onReorder, reordering, nameOf, renderRow }: Props<T>) {
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 8 } }),
  );
  const ids = items.map((item) => item.id);

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    onReorder(arrayMove(ids, ids.indexOf(Number(active.id)), ids.indexOf(Number(over.id))));
  }

  const controls = (item: T, index: number) =>
    reordering ? (
      <>
        <IconButton
          variant="plain"
          label={`Move ${nameOf(item)} up`}
          disabled={index === 0}
          onClick={() => onReorder(arrayMove(ids, index, index - 1))}
          icon={<ArrowUp aria-hidden strokeWidth={1.75} className="size-5" />}
        />
        <IconButton
          variant="plain"
          label={`Move ${nameOf(item)} down`}
          disabled={index === ids.length - 1}
          onClick={() => onReorder(arrayMove(ids, index, index + 1))}
          icon={<ArrowDown aria-hidden strokeWidth={1.75} className="size-5" />}
        />
        <GripVertical aria-hidden strokeWidth={1.75} className="size-5 text-label-3" />
      </>
    ) : null;

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ListGroup label={label}>
          {items.map((item, index) => (
            <SortableItem key={item.id} id={item.id}>
              {renderRow(item, controls(item, index))}
            </SortableItem>
          ))}
        </ListGroup>
      </SortableContext>
    </DndContext>
  );
}

function SortableItem({ id, children }: { id: number; children: ReactNode }) {
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const style: CSSProperties = {
    transform: `${CSS.Translate.toString(transform) ?? ""}${isDragging ? " scale(1.02)" : ""}` || undefined,
    transition,
  };
  return (
    <li
      ref={setNodeRef}
      style={style}
      {...listeners}
      className={`select-none border-t border-separator bg-surface first:border-t-0 [-webkit-touch-callout:none] motion-reduce:transition-none! ${
        isDragging ? "relative z-10 rounded-[14px] shadow-lg" : ""
      }`}
    >
      {children}
    </li>
  );
}

/** Top-bar control that switches reorder mode on ("Reorder") and off ("Done"). */
export function ReorderToggle({ reordering, onChange }: { reordering: boolean; onChange: (on: boolean) => void }) {
  return reordering ? (
    <Button variant="plain" onClick={() => onChange(false)} className="glass rounded-full">
      Done
    </Button>
  ) : (
    <IconButton label="Reorder" onClick={() => onChange(true)} icon={<ArrowUpDown aria-hidden strokeWidth={1.75} className="size-[22px]" />} />
  );
}
