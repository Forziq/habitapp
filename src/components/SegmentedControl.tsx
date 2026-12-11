type Option<T extends string | number> = { value: T; label: string };
type Props<T extends string | number> = {
  name: string;
  legend: string;
  options: Option<T>[];
  value: T;
  onChange: (value: T) => void;
};

/** A radio group drawn as a segmented control. */
export function SegmentedControl<T extends string | number>({ name, legend, options, value, onChange }: Props<T>) {
  return (
    <fieldset>
      <legend className="text-footnote mb-1 text-label-2">{legend}</legend>
      <div className="flex gap-0.5 rounded-xl bg-fill p-0.5">
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <label
              key={option.value}
              className={`text-subhead flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-[10px] px-2 text-center has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ${
                selected ? "bg-surface-elevated font-semibold text-label shadow-sm" : "text-label-2"
              }`}
            >
              <input
                type="radio"
                name={name}
                checked={selected}
                onChange={() => onChange(option.value)}
                className="sr-only"
              />
              {option.label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
