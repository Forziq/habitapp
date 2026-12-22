import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ListGroup } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { SectionLabel } from "@/components/Section";
import { fullDate, instantParts } from "@/lib/dates";

export const ROW_BORDER = "border-t border-line first:border-t-0";

/** A settings page's own title and back button. On desktop the section nav says where you are. */
export function PhoneHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="desk:hidden">
      <PageHeader title={title} subtitle={subtitle} actions={actions} back={{ href: "/settings", label: "Settings" }} />
    </div>
  );
}

/** A grouped list with a small heading. Children are `<li>` rows. */
export function Section({ title, note, aside, className = "", children }: { title: string; note?: ReactNode; aside?: ReactNode; className?: string; children: ReactNode }) {
  const id = `section-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section aria-labelledby={id} className={`flex min-w-0 flex-col gap-2.5 ${className}`}>
      <SectionLabel id={id} trailing={aside}>{title}</SectionLabel>
      <ListGroup label={title}>{children}</ListGroup>
      {note && <p className="text-small text-ink-2">{note}</p>}
    </section>
  );
}

/** A row that holds controls or text rather than navigating. */
export function Row({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <li className={`flex min-h-16 items-center gap-3 px-(--row-x) py-2.5 ${ROW_BORDER} ${className}`}>{children}</li>;
}

/** A row's name with one line under it. */
export function RowLabel({ title, note, htmlFor }: { title: ReactNode; note?: ReactNode; htmlFor?: string }) {
  const Tag = htmlFor ? "label" : "span";
  return (
    <Tag htmlFor={htmlFor} className="min-w-0 flex-1">
      <span className="block font-medium wrap-anywhere">{title}</span>
      {note && <span className="text-small mt-0.5 block text-ink-2">{note}</span>}
    </Tag>
  );
}

/** The icon in front of a row that opens something. */
export function RowIcon({ Icon }: { Icon: LucideIcon }) {
  return <span className="row grid size-10 place-items-center rounded-field text-ink-2"><Icon aria-hidden strokeWidth={1.8} className="size-5" /></span>;
}

const TONES = { accent: "text-accent", danger: "text-danger" };

/** A full-width text row that does one thing. */
export function ActionRow({ label, tone = "accent", onClick, disabled }: {
  label: string;
  tone?: keyof typeof TONES;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <li className={ROW_BORDER}>
      <button type="button" onClick={onClick} disabled={disabled} className={`min-h-14 w-full px-(--row-x) text-left font-medium -outline-offset-2 transition-colors duration-fast hover:bg-row disabled:opacity-55 ${TONES[tone]}`}>
        {label}
      </button>
    </li>
  );
}

export function addedLabel(iso: string): string {
  return `Added ${fullDate(instantParts(iso).date)}`;
}
