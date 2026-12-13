import type { ReactNode } from "react";

/** One clear next step: a short title, an optional line of context, and the action. */
export function EmptyState({ title, message, inset, children }: {
  title: string;
  message?: ReactNode;
  /** Inside a card that already has the outline on desktop. */
  inset?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className={`flex items-center gap-3 rounded-card border border-line bg-surface p-4 ${inset ? "desk:border-0" : ""}`}>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{title}</p>
        {message && <p className="text-small text-ink-2">{message}</p>}
      </div>
      {children}
    </div>
  );
}
