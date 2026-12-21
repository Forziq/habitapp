"use client";

import { useState, useTransition } from "react";
import { Chip } from "@/components/Chip";
import { Field, FieldError } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { DIRECTIONS, DIRECTION_LABELS, LOGGED_SOURCES, SOURCE_LABELS, type Direction } from "@/lib/trading";
import { createTrade, updateTrade } from "@/server/actions/trading";
import type { TradeView, TradingLists } from "@/server/services/trading";

const FORM_ID = "trade-form";

type Props = { open: boolean; onClose: () => void; lists: TradingLists; today: string; trade?: TradeView; onCreated?: (id: number) => void };

/** Logs a trade, or changes one. Tags, rules and comments of a saved trade are on its page. */
export function TradeSheet({ open, onClose, trade, ...rest }: Props) {
  return (
    <Sheet open={open} onClose={onClose} title={trade ? "Edit trade" : "Log a trade"} detent="large" primaryAction={{ label: "Save", form: FORM_ID }}>
      {open && <TradeForm trade={trade} onClose={onClose} {...rest} />}
    </Sheet>
  );
}

function toLocal(day: string, time: string | null, iso: string | null): string {
  if (!iso || !time) return "";
  // The Dublin calendar date, which differs from the app day after midnight.
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Dublin" }).format(new Date(iso));
  return `${date || day}T${time}`;
}

function TradeForm({ trade, lists, today, onClose, onCreated }: Omit<Props, "open">) {
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();
  const [direction, setDirection] = useState<Direction>(trade?.direction ?? "long");
  const [source, setSource] = useState<(typeof LOGGED_SOURCES)[number]>(trade?.source === "forex" ? "forex" : "futures");
  const [tags, setTags] = useState<string[]>([]);
  const [emotions, setEmotions] = useState<string[]>([]);
  const [values, setValues] = useState({
    instrument: trade?.instrument ?? "",
    accountId: trade?.account ? String(trade.account.id) : (lists.accounts.length === 1 ? String(lists.accounts[0].id) : ""),
    entryAt: trade ? toLocal(trade.day, trade.entryTime, trade.entryAt) : `${today}T`,
    exitAt: trade ? toLocal(trade.day, trade.exitTime, trade.exitAt) : "",
    entryPrice: trade?.entryPrice ?? "",
    exitPrice: trade?.exitPrice ?? "",
    stopPrice: trade?.stopPrice ?? "",
    targetPrice: trade?.targetPrice ?? "",
    size: trade?.size ?? "1",
    pnl: trade?.pnl ?? "",
    fees: trade?.fees === "0.00" ? "" : (trade?.fees ?? ""),
    setup: trade?.setup?.name ?? "",
    lesson: trade?.lesson ?? "",
    comment: "",
  });
  const bind = (key: keyof typeof values) => ({
    id: `trade-${key}`,
    value: values[key],
    onChange: (e: { target: { value: string } }) => setValues((all) => ({ ...all, [key]: e.target.value })),
  });
  const toggle = (set: typeof setTags) => (name: string) => set((all) => (all.includes(name) ? all.filter((n) => n !== name) : [...all, name]));
  const accounts = lists.accounts.filter((account) => account.source === source || String(account.id) === values.accountId);
  const currency = lists.accounts.find((account) => String(account.id) === values.accountId)?.currency ?? trade?.currency ?? "USD";

  function save(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    const orNull = (value: string) => (value.trim() === "" ? null : value);
    const fields = {
      source,
      direction,
      instrument: values.instrument,
      accountId: values.accountId ? Number(values.accountId) : null,
      entryAt: values.entryAt,
      exitAt: orNull(values.exitAt),
      entryPrice: values.entryPrice,
      exitPrice: orNull(values.exitPrice),
      stopPrice: orNull(values.stopPrice),
      targetPrice: orNull(values.targetPrice),
      size: values.size,
      pnl: orNull(values.pnl),
      fees: values.fees.trim() || "0",
      setup: orNull(values.setup),
      lesson: orNull(values.lesson),
    };
    startTransition(async () => {
      if (trade) {
        const result = await updateTrade({ id: trade.id, ...fields });
        if (!result.ok) return setError(result.error);
        toast("Trade saved");
      } else {
        const result = await createTrade({ ...fields, tags, emotions, ...(values.comment.trim() && { comment: values.comment }) });
        if (!result.ok) return setError(result.error);
        toast("Trade logged, queued for Claude's review");
        onCreated?.(result.data.id);
      }
      onClose();
    });
  }

  const decimal = { figure: true, inputMode: "decimal" as const, autoComplete: "off" };
  return (
    <form id={FORM_ID} onSubmit={save} className="space-y-4">
      {error && <FieldError>{error}</FieldError>}
      <SegmentedControl name="trade-source" legend="Market" options={LOGGED_SOURCES.map((value) => ({ value, label: SOURCE_LABELS[value] }))} value={source} onChange={setSource} />
      <SegmentedControl name="trade-direction" legend="Direction" options={DIRECTIONS.map((value) => ({ value, label: DIRECTION_LABELS[value] }))} value={direction} onChange={setDirection} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Instrument" strong required placeholder={source === "forex" ? "EURUSD" : "MES"} autoCapitalize="characters" autoComplete="off" {...bind("instrument")} />
        <Field label="Size" required {...decimal} {...bind("size")} />
      </div>
      {accounts.length > 0 && (
        <Field as="select" label="Account" {...bind("accountId")}>
          <option value="">None</option>
          {accounts.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name} ({account.currency})
            </option>
          ))}
        </Field>
      )}
      <Field label="Entry time" type="datetime-local" figure required {...bind("entryAt")} />
      <Field label="Exit time (empty while open)" type="datetime-local" figure {...bind("exitAt")} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Entry price" required {...decimal} {...bind("entryPrice")} />
        <Field label="Exit price" {...decimal} {...bind("exitPrice")} />
        <Field label="Stop" {...decimal} {...bind("stopPrice")} />
        <Field label="Target" {...decimal} {...bind("targetPrice")} />
        <Field label={`P&L before fees (${currency})`} figure autoComplete="off" {...bind("pnl")} />
        <Field label={`Fees (${currency})`} {...decimal} {...bind("fees")} />
      </div>
      <Field label="Setup" list="trade-setups" autoComplete="off" {...bind("setup")} />
      <datalist id="trade-setups">
        {lists.setups.map((setup) => (
          <option key={setup.id} value={setup.name} />
        ))}
      </datalist>
      <Field label="Lesson" maxLength={500} autoComplete="off" {...bind("lesson")} />
      {!trade && (
        <>
          <ChipGroup legend="Tags" options={lists.tags.map((tag) => tag.name)} selected={tags} onToggle={toggle(setTags)} />
          <ChipGroup legend="Emotions" options={lists.emotions.map((emotion) => emotion.name)} selected={emotions} onToggle={toggle(setEmotions)} />
          <Field as="textarea" label="Comment" rows={3} maxLength={4000} {...bind("comment")} />
        </>
      )}
    </form>
  );
}

export function ChipGroup({ legend, options, selected, onToggle }: { legend: string; options: string[]; selected: string[]; onToggle: (name: string) => void }) {
  if (options.length === 0) return null;
  return (
    <div role="group" aria-label={legend}>
      <p aria-hidden className="text-label text-ink-3">{legend}</p>
      <div className="flex flex-wrap gap-x-1.5">
        {options.map((name) => (
          <Chip key={name} kind="choice" selected={selected.includes(name)} onClick={() => onToggle(name)}>
            {name}
          </Chip>
        ))}
      </div>
    </div>
  );
}
