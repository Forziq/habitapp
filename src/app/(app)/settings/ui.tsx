import type { ReactNode } from "react";

export const field = "min-h-12 rounded-xl border border-separator bg-background px-4";

export function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = `section-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section aria-labelledby={id} className="space-y-2">
      <h2 id={id} className="px-1 text-sm font-semibold uppercase tracking-wide text-muted">{title}</h2>
      <div className="space-y-3 rounded-2xl bg-surface p-4">{children}</div>
    </section>
  );
}

export function addedLabel(iso: string): string {
  return `Added ${new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Europe/Dublin",
  }).format(new Date(iso))}`;
}
