"use client";

import { chipClass } from "@/components/Chip";
import { CountUp } from "@/components/CountUp";
import { ToneSquare } from "@/components/TonePicker";
import { currencySymbol, splitCents, type Currency } from "@/lib/money";
import type { MoneyListItem } from "@/server/services/money";

/** The page's one big number, its cents smaller. */
export function BigAmount({ amount }: { amount: string }) {
  const [whole, cents] = splitCents(amount);
  const size = whole.length > 9 ? "text-[1.75rem] desk:text-[2.25rem]" : whole.length > 7 ? "text-[2.25rem] desk:text-[2.75rem]" : "text-[3.25rem] desk:text-[3.75rem]";
  return (
    <p className={`mono whitespace-nowrap font-medium leading-tight tracking-[-0.03em] ${size}`}>
      <CountUp text={whole} />
      <span className="-ml-1 text-2xl tracking-[-0.03em] text-ink-2">{cents}</span>
    </p>
  );
}

const NAMES: Record<Currency, string> = { EUR: "euro", USD: "dollars", GBP: "pounds" };

/** The figure is the field. */
export function AmountField({ id, value, currency, invalid, onChange }: { id: string; value: string; currency: Currency; invalid: boolean; onChange: (value: string) => void }) {
  return (
    <label htmlFor={id} className="flex cursor-text items-baseline justify-center gap-1.5 py-1">
      <span aria-hidden className="text-title text-ink-2">{currencySymbol(currency)}</span>
      <input
        id={id}
        data-autofocus
        aria-label={`Amount in ${NAMES[currency]}`}
        aria-invalid={invalid || undefined}
        inputMode="decimal"
        autoComplete="off"
        placeholder="0.00"
        maxLength={14}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        style={{ width: `calc(${Math.max(4, value.length)}ch + 1.25rem)` }}
        className="figure-lg max-w-[85%] rounded-field px-2 bg-transparent text-ink outline-hidden placeholder:text-ink-3 focus-visible:ring-2 focus-visible:ring-accent aria-invalid:text-danger"
      />
    </label>
  );
}

/** Which list it goes to. An archived one is only offered to what is in it already. */
export function ListPicker({ name, lists, value, onChange }: { name: string; lists: MoneyListItem[]; value: number; onChange: (id: number) => void }) {
  return (
    <fieldset className="min-w-0">
      <legend className="text-field-label mb-1.5">List</legend>
      <div className="flex flex-wrap gap-2">
        {lists
          .filter((list) => !list.archived || list.id === value)
          .map((list) => (
            <label key={list.id} className={`${chipClass(list.id === value)} max-w-full cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent`}>
              <input type="radio" name={name} checked={list.id === value} onChange={() => onChange(list.id)} className="sr-only" />
              <ToneSquare tone={list.colour} />
              <span className="truncate">{list.name}</span>
            </label>
          ))}
      </div>
    </fieldset>
  );
}
