import type { CSSProperties, ReactNode } from "react";

/** A flat surface with a 1 px line. `index` staggers it on a page's first load. */
export function Card({ children, index = 0, className = "", as: Tag = "div", ...rest }: {
  children: ReactNode;
  index?: number;
  className?: string;
  as?: "div" | "section" | "aside";
  "aria-labelledby"?: string;
  "aria-label"?: string;
}) {
  return (
    <Tag style={{ "--i": index } as CSSProperties} className={`rise rounded-card border border-line bg-surface ${className}`} {...rest}>
      {children}
    </Tag>
  );
}

/** A stat: label, big figure, and a line of context. */
export function StatCard({ label, children, note, footer, index, size = "lg" }: {
  label: string;
  children: ReactNode;
  note?: ReactNode;
  /** Sits on the bottom edge, e.g. a bar. */
  footer?: ReactNode;
  index?: number;
  size?: "md" | "lg";
}) {
  return (
    <Card index={index} className="flex min-w-0 flex-col p-4">
      <h2 className="text-label text-ink-3">{label}</h2>
      <p className={`mt-2 ${size === "lg" ? "figure-lg" : "figure-md"}`}>{children}</p>
      {note && <div className="text-small mt-1 truncate text-ink-2">{note}</div>}
      {footer && <div className="mt-auto pt-2">{footer}</div>}
    </Card>
  );
}

/** The small capitals heading above a group. */
export function SectionLabel({ id, children, tone, trailing, as: Tag = "h2" }: {
  id?: string;
  children: ReactNode;
  tone?: "danger";
  trailing?: ReactNode;
  as?: "h2" | "h3";
}) {
  return (
    <div className="flex min-h-4 items-center gap-2 px-1">
      <Tag id={id} className={`text-label ${tone === "danger" ? "text-danger" : "text-ink-3"}`}>
        {children}
      </Tag>
      {trailing}
    </div>
  );
}
