import { ChevronDown, CircleAlert } from "lucide-react";
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

/** Text is 16 px so iOS doesn't zoom on focus. */
export const fieldClass =
  "row min-h-12 w-full rounded-field px-3.5 text-body text-ink outline-hidden transition-colors duration-fast placeholder:text-ink-3 focus:border-accent focus:ring-1 focus:ring-accent disabled:opacity-55 aria-invalid:border-danger aria-invalid:ring-1 aria-invalid:ring-danger";

/** A time on its own in a row, as wide as the time it shows. */
export const timeClass = `${fieldClass} mono min-h-11! w-auto! shrink-0 appearance-none px-3.5! text-center text-control [&::-webkit-calendar-picker-indicator]:hidden`;

type Control =
  | ({ as?: "input" } & InputHTMLAttributes<HTMLInputElement>)
  | ({ as: "select"; children: ReactNode } & SelectHTMLAttributes<HTMLSelectElement>)
  | ({ as: "textarea" } & TextareaHTMLAttributes<HTMLTextAreaElement>);

type Props = {
  id: string;
  label: string;
  className?: string;
  /** Times, dates and numbers are set in the figure face. */
  figure?: boolean;
  /** For the one field that names the thing. */
  strong?: boolean;
  error?: string;
} & Control;

/** A labelled input, select or textarea. */
export function Field({ id, label, className = "", figure, strong, error, ...control }: Props) {
  const invalid = error ? { "aria-invalid": true, "aria-describedby": `${id}-error` } : {};
  const face = `${figure ? "mono" : ""} ${strong ? "font-medium" : ""}`;
  return (
    <div className={`min-w-0 ${className}`}>
      <label htmlFor={id} className="text-field-label mb-1.5 block">
        {label}
      </label>
      {control.as === "select" ? (
        <span className="relative block">
          <select id={id} {...omitAs(control)} {...invalid} className={`${fieldClass} ${face} appearance-none truncate pr-10`} />
          <ChevronDown aria-hidden strokeWidth={1.8} className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
        </span>
      ) : control.as === "textarea" ? (
        <textarea id={id} {...omitAs(control)} {...invalid} className={`${fieldClass} h-auto resize-none py-3`} />
      ) : (
        <input id={id} data-empty={control.type === "time" && control.value === "" ? "" : undefined} {...omitAs(control)} {...invalid} className={`${fieldClass} ${face} appearance-none`} />
      )}
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </div>
  );
}

export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} role="alert" className="text-small mt-1.5 flex gap-1.5 text-danger">
      <CircleAlert aria-hidden strokeWidth={1.8} className="mt-px size-4 shrink-0" />
      {children}
    </p>
  );
}

function omitAs<T extends { as?: string }>({ as: _as, ...rest }: T) {
  void _as;
  return rest;
}
