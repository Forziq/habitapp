"use client";

import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { Chip } from "@/components/Chip";
import { Field, FieldError, fieldClass } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { Toggle } from "@/components/Toggle";
import { addDays } from "@/lib/day";
import { CURRENCIES, formatMoney, HOME_CURRENCY, MONEY_KIND_LABELS, MONEY_KINDS, type CategoryItem, type Currency, type MoneyKind } from "@/lib/money";
import { minorToDecimal, parseMoney } from "@/lib/trading";
import { createEntry, deleteEntry, restoreEntry, updateEntry } from "@/server/actions/money";
import type { EntryItem, MoneyListItem } from "@/server/services/money";
import { CategoryPicker } from "./categories";
import { AmountField, ListPicker } from "./shared";

const FORM_ID = "money-entry-form";

type Props = {
  open: boolean;
  onClose: () => void;
  today: string;
  lists: MoneyListItem[];
  /** The list a new entry starts in. */
  usualList: number;
  categories: CategoryItem[];
  entry?: EntryItem;
};

/** Writes down an amount, or changes one. The usual case is the amount and Save: the rest is filled in. */
export function EntrySheet({ open, onClose, entry, ...rest }: Props) {
  const toast = useToast();
  const [saving, setSaving] = useState(false);

  async function remove(entryId: number) {
    onClose();
    const result = await deleteEntry(entryId);
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast("Entry deleted", {
      action: {
        label: "Undo",
        onClick: async () => {
          const back = await restoreEntry(entryId);
          if (!back.ok) toast(back.error, { tone: "error" });
        },
      },
    });
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={entry ? "Edit entry" : "Add an entry"}
      primaryAction={{ label: saving ? "Saving…" : "Save", form: FORM_ID, working: saving }}
      secondaryAction={entry && { label: "Delete", onClick: () => void remove(entry.id), disabled: saving }}
    >
      {open && <EntryForm entry={entry} saving={saving} setSaving={setSaving} onClose={onClose} {...rest} />}
    </Sheet>
  );
}

function EntryForm({ entry, today, lists, usualList, categories, saving, setSaving, onClose }: Omit<Props, "open"> & { saving: boolean; setSaving: (saving: boolean) => void }) {
  const toast = useToast();
  const yesterday = addDays(today, -1);
  const [amount, setAmount] = useState(entry ? minorToDecimal(entry.amountMinor, entry.currency) : "");
  const [kind, setKind] = useState<MoneyKind>(entry?.kind ?? "expense");
  const [listId, setListId] = useState(entry?.listId ?? usualList);
  const [date, setDate] = useState(entry?.date ?? today);
  const [picking, setPicking] = useState(entry !== undefined && entry.date !== today && entry.date !== yesterday);
  const [note, setNote] = useState(entry?.note ?? "");
  const [category, setCategory] = useState<string | null>(entry?.category ?? null);
  /** What he said here. undefined: he hasn't, so it stays as it is, or goes by the list. */
  const [profit, setProfit] = useState<boolean>();
  const byList = lists.find((list) => list.id === listId)?.countsAsProfit ?? false;
  const counts = profit ?? (entry && (entry.profitBy !== null || entry.listId === listId) ? entry.profit : byList);
  const [currency, setCurrency] = useState<Currency>(entry?.currency ?? HOME_CURRENCY);
  const [error, setError] = useState<string>();

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const input = { kind, amount, currency, listId, date, note, profit };
    // Left open on a new entry, it takes what the same note had last time.
    const result = entry ? await updateEntry(entry.id, { ...input, category }) : await createEntry({ ...input, category: category ?? undefined });
    setSaving(false);
    if (!result.ok) return setError(result.error);
    onClose();
    pressField();
    toast(entry ? "Entry saved" : `Added ${formatMoney(parseMoney(amount) ?? 0, currency)} to ${lists.find((list) => list.id === listId)?.name}`);
  }

  return (
    <form id={FORM_ID} onSubmit={save} noValidate className="flex flex-col gap-4">
      {error && <FieldError>{error}</FieldError>}
      <AmountField
        id="entry-amount"
        value={amount}
        currency={currency}
        invalid={error !== undefined && !parseMoney(amount)}
        onChange={(value) => {
          setAmount(value);
          setError(undefined);
        }}
      />
      <SegmentedControl name="entry-kind" legend="Kind" hideLegend options={MONEY_KINDS.map((value) => ({ value, label: MONEY_KIND_LABELS[value] }))} value={kind} onChange={setKind} />
      <ListPicker name="entry-list" lists={lists} value={listId} onChange={setListId} />
      <div role="group" aria-label="Day" className="flex flex-col gap-2">
        <p aria-hidden className="text-field-label">Day</p>
        <div className="flex flex-wrap gap-2">
          {[{ label: "Today", value: today }, { label: "Yesterday", value: yesterday }].map(({ label, value }) => (
            <Chip
              key={label}
              selected={!picking && date === value}
              onClick={() => {
                setPicking(false);
                setDate(value);
              }}
            >
              {label}
            </Chip>
          ))}
          <Chip selected={picking} onClick={() => setPicking(true)}>Another day</Chip>
        </div>
        {picking && <input type="date" aria-label="Date" required max={today} value={date} onChange={(event) => setDate(event.target.value)} className={`${fieldClass} mono appearance-none`} />}
      </div>
      <Field id="entry-note" label="Note (optional)" maxLength={200} autoComplete="off" placeholder={kind === "income" ? "Wages" : "Groceries"} value={note} onChange={(event) => setNote(event.target.value)} />
      {kind === "expense" && <CategoryPicker choices={categories} value={category} onChange={setCategory} />}
      <div className="flex min-h-11 items-center gap-3">
        <span aria-hidden className="flex-1">
          <span className="block font-medium">Counts as profit</span>
          <span className="text-small block text-ink-2">{profit === undefined && entry?.profitBy === "claude" ? "Added by Claude" : "From reselling and trading"}</span>
        </span>
        <Toggle id="entry-profit" label="Counts as profit" checked={counts} onChange={setProfit} />
      </div>
      <details open={currency !== HOME_CURRENCY || undefined} className="group">
        <summary className="-mx-2 flex min-h-11 w-fit cursor-pointer list-none items-center gap-1 rounded-lg px-2 text-sm font-medium text-accent [&::-webkit-details-marker]:hidden">
          Another currency
          <ChevronDown aria-hidden strokeWidth={1.8} className="size-4 transition-[rotate] duration-fast group-open:rotate-180" />
        </summary>
        <SegmentedControl name="entry-currency" legend="Currency" hideLegend options={CURRENCIES.map((value) => ({ value, label: value }))} value={currency} onChange={setCurrency} className="mt-1.5" />
      </details>
    </form>
  );
}
