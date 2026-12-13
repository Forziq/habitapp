import type { ReactNode } from "react";
import { SectionLabel } from "@/components/Card";
import { ListGroup } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { fullDate, instantParts } from "@/lib/dates";

export const ROW_BORDER = "border-t border-line first:border-t-0";

/** A settings page's own title and back button. On desktop the section nav says where you are. */
export function PhoneHeader({ title, subtitle }: { title: string; subtitle?: ReactNode }) {
  return (
    <div className="desk:hidden">
      <PageHeader title={title} subtitle={subtitle} back={{ href: "/settings", label: "Settings" }} />
    </div>
  );
}

/** A grouped list with a small heading. Children are `<li>` rows. */
export function Section({ title, note, className = "", children }: { title: string; note?: ReactNode; className?: string; children: ReactNode }) {
  const id = `section-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section aria-labelledby={id} className={`space-y-1.5 ${className}`}>
      <SectionLabel id={id}>{title}</SectionLabel>
      <ListGroup label={title}>{children}</ListGroup>
      {note && <p className="text-small px-1 text-ink-2">{note}</p>}
    </section>
  );
}

/** A row that holds controls or text rather than navigating. */
export function Row({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <li className={`flex min-h-14 items-center gap-3 px-3.5 py-2 ${ROW_BORDER} ${className}`}>{children}</li>;
}

/** A label with its control: stacked on phones, side by side on desktop. */
export function ControlRow({ label, note, children }: { label: ReactNode; note?: string; children: ReactNode }) {
  return (
    <li className={`flex flex-col gap-2.5 px-3.5 py-3 desk:min-h-14 desk:flex-row desk:items-center desk:gap-6 desk:py-2 ${ROW_BORDER}`}>
      <div className="desk:flex-1">
        {label}
        {note && <p className="text-small mt-0.5 max-w-96 text-ink-2 max-desk:hidden">{note}</p>}
      </div>
      {children}
    </li>
  );
}

const TONES = { accent: "text-accent-text", danger: "text-danger" };

/** A full-width text row that does one thing. */
export function ActionRow({ label, tone = "accent", onClick, disabled }: {
  label: string;
  tone?: keyof typeof TONES;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <li className={ROW_BORDER}>
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className={`min-h-14 w-full px-3.5 text-left -outline-offset-2 transition-colors duration-fast hover:bg-raised disabled:text-ink-3 disabled:hover:bg-transparent ${TONES[tone]}`}
      >
        {label}
      </button>
    </li>
  );
}

export function addedLabel(iso: string): string {
  return `Added ${fullDate(instantParts(iso).date)}`;
}
