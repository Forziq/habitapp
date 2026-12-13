"use client";

import { deleteHabit } from "@/server/actions/habits";
import { ConfirmSheet } from "./ConfirmSheet";
import { useToast } from "./Toast";

type Props = {
  habit: { id: number; name: string; loggedDays: number } | null;
  onClose: () => void;
  /** Left out when it's archived already. */
  onArchive?: () => void;
  onDeleted?: () => void;
};

export function DeleteHabitSheet({ habit, onClose, onArchive, onDeleted }: Props) {
  const toast = useToast();

  async function confirm() {
    if (!habit) return;
    onClose();
    const result = await deleteHabit(habit.id);
    if (result.ok) onDeleted?.();
    else toast(result.error, { tone: "error" });
  }

  const days = habit?.loggedDays ?? 0;
  const loss = days === 0 ? "It has no history yet." : `This removes ${days} ${days === 1 ? "day" : "days"} of history for good.`;
  return (
    <ConfirmSheet
      open={habit !== null}
      title={`Delete ${habit?.name}?`}
      message={onArchive ? `${loss} Archive hides it and keeps the history.` : loss}
      confirmLabel="Delete habit"
      onConfirm={confirm}
      alternative={
        onArchive && {
          label: "Archive instead",
          onClick: () => {
            onClose();
            onArchive();
          },
        }
      }
      onCancel={onClose}
    />
  );
}
