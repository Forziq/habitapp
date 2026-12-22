import type { ReactNode } from "react";

/** One figure with its name and a few words, in a row of two or three. */
export function StatTile({ label, note, children }: { label: string; note?: ReactNode; children: ReactNode }) {
  return (
    <div className="row flex min-w-0 flex-col gap-0.5 rounded-row px-3 py-3.5 desk:px-4">
      <h2 className="eyebrow text-[0.6875rem]!">{label}</h2>
      <p className="mono text-xl font-medium desk:text-2xl">{children}</p>
      {note && <p className="text-small text-ink-2">{note}</p>}
    </div>
  );
}
