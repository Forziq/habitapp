"use client";

import { SlidersHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Chip } from "@/components/Chip";
import { Sheet } from "@/components/Sheet";

export type FilterGroup = {
  /** Its name in the address. */
  key: string;
  legend: string;
  options: { value: string; label: string }[];
  value: string;
  /** The chip while nothing is chosen, e.g. "All markets". Left out when there is always a choice. */
  none?: string;
};

type Choice = Record<string, string>;

/** The button beside the dates, which opens one sheet with every filter. It is marked while one is on. The address holds the choice. */
export function FilterButton({ path, groups, keep = {} }: { path: string; groups: FilterGroup[]; /** What else the address holds. */ keep?: Choice }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const current = Object.fromEntries(groups.map(({ key, value }) => [key, value]));
  const [chosen, setChosen] = useState<Choice>(current);

  const on = groups.flatMap(({ none, options, value }) => (none && value !== "" ? [options.find((option) => option.value === value)?.label ?? value] : []));

  function show() {
    setChosen(current);
    setOpen(true);
  }

  function apply(choice: Choice) {
    setOpen(false);
    router.replace(`${path}?${new URLSearchParams(Object.entries({ ...keep, ...choice }).filter(([, value]) => value))}`, { scroll: false });
  }

  function choose(key: string, value: string) {
    setChosen((all) => ({
      ...all,
      [key]: value,
      // Another market may not have trades in the chosen currency.
      ...(key === "source" && "currency" in all && { currency: "" }),
    }));
  }

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={on.length > 0 ? `Filter, on: ${on.join(", ")}` : `Filter by ${groups.map(({ legend }) => legend.toLowerCase()).join(", ")}`}
        onClick={show}
        className={`${on.length > 0 ? "border border-accent bg-accent-soft" : "row hover:border-accent"} grid size-11 shrink-0 place-items-center rounded-button transition-[border-color,scale] duration-fast active:scale-[0.97]`}
      >
        <SlidersHorizontal aria-hidden strokeWidth={1.8} className="size-5" />
      </button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Filter"
        primaryAction={{ label: "Show trades", onClick: () => apply(chosen) }}
        secondaryAction={{ label: "Clear", onClick: () => apply({}) }}
      >
        <div className="flex flex-col gap-5">
          {groups.map(({ key, legend, options, none }) => (
            <div key={key} role="group" aria-label={legend}>
              <p aria-hidden className="text-field-label mb-1.5">{legend}</p>
              <div className="flex flex-wrap gap-2">
                {[...(none ? [{ value: "", label: "All" }] : []), ...options].map(({ value, label }) => (
                  <Chip key={value} selected={chosen[key] === value} onClick={() => choose(key, value)}>{label}</Chip>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Sheet>
    </>
  );
}

/** What the filter leaves, in words, and the way back to everything. */
export function FilterLine({ path, groups, keep = {} }: { path: string; groups: FilterGroup[]; keep?: Choice }) {
  const router = useRouter();
  const on = groups.flatMap(({ none, options, value }) => (none && value !== "" ? [options.find((option) => option.value === value)?.label ?? value] : []));
  if (on.length === 0) return null;
  return (
    <p className="text-small -my-2 flex items-center justify-between gap-3 text-ink-2">
      <span className="min-w-0 wrap-anywhere">Only {on.join(" · ")}</span>
      <button type="button" onClick={() => router.replace(`${path}?${new URLSearchParams(keep)}`, { scroll: false })} className="-mr-2 min-h-11 px-2 font-medium text-accent">Show all</button>
    </p>
  );
}
