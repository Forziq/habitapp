import { ChevronsUpDown } from "lucide-react";
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

export const fieldClass =
  "h-11 w-full rounded-xl bg-fill px-4 text-callout text-label placeholder:text-label-3 disabled:text-label-2";

type Control =
  | ({ as?: "input" } & InputHTMLAttributes<HTMLInputElement>)
  | ({ as: "select"; children: ReactNode } & SelectHTMLAttributes<HTMLSelectElement>)
  | ({ as: "textarea" } & TextareaHTMLAttributes<HTMLTextAreaElement>);

type Props = { id: string; label: string; className?: string } & Control;

/** A labelled input, select or textarea. Text is 16 px so iOS doesn't zoom on focus. */
export function Field({ id, label, className = "", ...control }: Props) {
  return (
    <div className={className}>
      <label htmlFor={id} className="text-footnote mb-1 block text-label-2">
        {label}
      </label>
      {control.as === "select" ? (
        <span className="relative block">
          <select id={id} {...omitAs(control)} className={`${fieldClass} appearance-none pr-10`} />
          <ChevronsUpDown aria-hidden strokeWidth={1.75} className="pointer-events-none absolute right-3 top-1/2 size-5 -translate-y-1/2 text-label-2" />
        </span>
      ) : control.as === "textarea" ? (
        <textarea id={id} {...omitAs(control)} className={`${fieldClass} py-3`} />
      ) : (
        <input id={id} {...omitAs(control)} className={fieldClass} />
      )}
    </div>
  );
}

function omitAs<T extends { as?: string }>({ as: _as, ...rest }: T) {
  void _as;
  return rest;
}
