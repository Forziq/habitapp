"use client";

import { ChevronDown } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Chip, chipClass } from "@/components/Chip";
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

/** What is on show, as chips. Any of them opens one sheet with every filter. The address holds the choice. */
export function FilterBar({ path, groups }: { path: string; groups: FilterGroup[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const current = Object.fromEntries(groups.map(({ key, value }) => [key, value]));
  const [chosen, setChosen] = useState<Choice>(current);

  function show() {
    setChosen(current);
    setOpen(true);
  }

  function apply(choice: Choice) {
    setOpen(false);
    router.replace(`${path}?${new URLSearchParams(Object.entries(choice).filter(([, value]) => value))}`, { scroll: false });
  }

  function choose(key: string, value: string) {
    setChosen((all) => ({
      ...all,
      [key]: value,
      // Backtests are dated by their chart, so picking them shows every date.
      ...(key === "kind" && value === "backtest" && { days: "all" }),
      // Another type or market may not have trades in the chosen currency.
      ...((key === "kind" || key === "source") && "currency" in all && { currency: "" }),
    }));
  }

  return (
    <>
      <div role="group" aria-label="Filters" className="flex flex-wrap gap-2">
        {groups.map(({ key, options, value, none }) => (
          <button key={key} type="button" aria-haspopup="dialog" onClick={show} className={chipClass(value !== "")}>
            {value === "" ? none : (options.find((option) => option.value === value)?.label ?? value)}
            <ChevronDown aria-hidden strokeWidth={1.8} className="size-4" />
          </button>
        ))}
      </div>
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
