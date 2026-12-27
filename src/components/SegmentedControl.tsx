import type { ReactNode } from "react";

type Option<T extends string | number> = { value: T; label: ReactNode };
type Props<T extends string | number> = {
  name: string;
  legend: string;
  /** Keeps the legend for screen readers only, when a visible label sits next to the control. */
  hideLegend?: boolean;
  options: Option<T>[];
  /** null: none chosen yet. */
  value: T | null;
  onChange: (value: T) => void;
  /** One row of 44 px, for beside a title or another button. */
  small?: boolean;
  className?: string;
};

/** Two to five short options side by side, one of them chosen. */
export function SegmentedControl<T extends string | number>({ name, legend, hideLegend, options, value, onChange, small, className = "" }: Props<T>) {
  return (
    <fieldset className={`min-w-0 ${className}`}>
      <legend className={hideLegend ? "sr-only" : "text-field-label mb-1.5"}>{legend}</legend>
      <div className={`row flex rounded-button ${small ? "h-11 px-0.5" : "min-h-12 p-[3px]"}`}>
        {options.map((option) => (
          <label
            key={option.value}
            className={`flex min-h-11 min-w-11 flex-auto cursor-pointer items-center justify-center border px-1.5 text-center font-medium ${small ? "-my-px rounded-field text-[0.8125rem]" : "rounded-[11px] text-sm"} transition-colors duration-fast has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent ${
              option.value === value ? "border-accent bg-accent-soft text-ink" : "border-transparent text-ink-2 hover:text-ink"
            }`}
          >
            <input type="radio" name={name} checked={option.value === value} onChange={() => onChange(option.value)} className="sr-only" />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
