import type { ReactNode } from "react";

/** The small capitals heading of a section. On the phone its node sits on the page's spine. */
export function SectionLabel({ id, children, tone, trailing, node = "open", as: Tag = "h2" }: {
  id?: string;
  children: ReactNode;
  tone?: "danger";
  /** A few words, a count or an action at the other end. */
  trailing?: ReactNode;
  /** filled: where Egor is now, once a page at most. */
  node?: "open" | "filled" | "none";
  as?: "h2" | "h3";
}) {
  return (
    <div className="relative flex min-h-5 items-center justify-between gap-3">
      {node !== "none" && <SpineNode filled={node === "filled"} className="top-1.5" />}
      <Tag id={id} className={`eyebrow ${tone === "danger" ? "text-danger!" : "text-ink-2!"}`}>{children}</Tag>
      {trailing && <span className="text-small flex items-center gap-2 text-ink-2">{trailing}</span>}
    </div>
  );
}

/** A dot on the spine down the phone's left gutter. */
export function SpineNode({ filled, className }: { filled?: boolean; className: string }) {
  return (
    <span
      aria-hidden
      className={`spine-node absolute -left-[19.5px] size-[7px] rounded-full desk:hidden ${filled ? "bg-accent" : "border-[1.5px] border-node bg-ground"} ${className}`}
    />
  );
}

/** A part of a page under its small heading. */
export function Section({ label, title = label, node, aside, tone, className = "", children }: {
  /** Names the region. */
  label: string;
  title?: ReactNode;
  node?: "open" | "filled" | "none";
  aside?: ReactNode;
  tone?: "danger";
  className?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={label} className={`flex min-w-0 flex-col gap-2.5 ${className}`}>
      <SectionLabel node={node} trailing={aside} tone={tone}>{title}</SectionLabel>
      {children}
    </section>
  );
}
