import type { ReactNode } from "react";

/** A short sentence and, as children, a tinted Button for the next action. */
export function EmptyState({ message, children }: { message: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-[20px] bg-surface px-4 py-6 text-center">
      <p className="text-label-2">{message}</p>
      {children}
    </div>
  );
}
