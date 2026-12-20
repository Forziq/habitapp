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
  className?: string;
};

/** A radio group drawn as a raised track with a pill that slides to the chosen option. */
export function SegmentedControl<T extends string | number>({ name, legend, hideLegend, options, value, onChange, className = "" }: Props<T>) {
  const index = options.findIndex((option) => option.value === value);
  return (
    <fieldset className={`min-w-0 ${className}`}>
      <legend className={hideLegend ? "sr-only" : "text-label mb-1.5 text-ink-3"}>{legend}</legend>
      <div className="rounded-control bg-raised p-[3px]">
        <div className="relative flex">
          {index >= 0 && (
            <span
              aria-hidden
              style={{ width: `${100 / options.length}%`, transform: `translateX(${index * 100}%)` }}
              className="absolute inset-y-0 left-0 rounded-[6px] bg-surface ring-1 ring-line transition-transform duration-base ease-standard"
            />
          )}
          {options.map((option) => (
            <label
              key={option.value}
              // 44 px to touch, 36 px to look at: the margin lets it reach over the track's edge.
              className={`relative -my-1 flex min-h-11 flex-1 basis-0 cursor-pointer items-center justify-center rounded-[6px] px-1 text-center text-sm font-semibold transition-colors duration-fast has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ${
                option.value === value ? "text-ink" : "text-ink-2"
              }`}
            >
              <input type="radio" name={name} checked={option.value === value} onChange={() => onChange(option.value)} className="sr-only" />
              {option.label}
            </label>
          ))}
        </div>
      </div>
    </fieldset>
  );
}
