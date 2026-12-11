import type { ReactNode } from "react";

export function EmptyState({ message, children }: { message: string; children?: ReactNode }) {
  return (
    <div className="rounded-2xl bg-surface px-4 py-8 text-center text-label-2">
      <p>{message}</p>
      {children && <div className="mt-3">{children}</div>}
    </div>
  );
}
