import type { ReactNode } from "react";
import { ListGroup } from "@/components/ListGroup";

export const ROW_BORDER = "border-t border-separator first:border-t-0";

/** A grouped list with a Footnote header. Children are `<li>` rows. */
export function Section({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  const id = `section-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section aria-labelledby={id} className="space-y-2">
      <h2 id={id} className="text-footnote px-4 font-semibold text-label-2">{title}</h2>
      <ListGroup label={title}>{children}</ListGroup>
      {note && <p className="text-footnote px-4 text-label-2">{note}</p>}
    </section>
  );
}

/** A row that holds controls or text rather than navigating. */
export function Row({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <li className={`flex min-h-[52px] items-center gap-3 px-4 py-2 ${ROW_BORDER} ${className}`}>{children}</li>;
}

const TONES = { accent: "text-accent-text", danger: "text-danger" };

/** A full-width text row that does one thing. */
export function ActionRow({
  label,
  tone = "accent",
  onClick,
  disabled,
  type = "button",
}: {
  label: string;
  tone?: keyof typeof TONES;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
}) {
  return (
    <li className={ROW_BORDER}>
      <button
        type={type}
        onClick={onClick}
        disabled={disabled}
        className={`text-body min-h-[52px] w-full px-4 text-left disabled:text-label-2 ${TONES[tone]}`}
      >
        {label}
      </button>
    </li>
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
