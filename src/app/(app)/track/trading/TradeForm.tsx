"use client";

import { ImagePlus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/Button";
import { Chip } from "@/components/Chip";
import { Field, FieldError } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { forexPnl, formatPips, parsePair, tradePips, typedPrice } from "@/lib/forex";
import { DIRECTIONS, DIRECTION_LABELS, formatPnl, KIND_LABELS, LOGGED_SOURCES, SOURCE_LABELS, TRADE_KINDS, type Direction, type TradeKind } from "@/lib/trading";
import { uploadImage } from "@/lib/upload";
import { createTrade, screenshotUploadUrl, updateTrade } from "@/server/actions/trading";
import type { TradeView, TradingLists } from "@/server/services/trading";

const FORM_ID = "trade-form";

type Props = {
  open: boolean;
  onClose: () => void;
  lists: TradingLists;
  /** What a new trade starts as. */
  kind?: TradeKind;
  trade?: TradeView;
  onCreated?: (id: number) => void;
};

/** Logs a trade, or changes one. Tags, rules, comments and screenshots of a saved trade are on its page. */
export function TradeSheet({ open, onClose, trade, ...rest }: Props) {
  const [saving, setSaving] = useState(false);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      locked={saving}
      title={trade ? "Edit trade" : "Log a trade"}
      detent="large"
      primaryAction={{ label: saving ? "Saving…" : "Save", form: FORM_ID, disabled: saving }}
    >
      {open && <TradeForm trade={trade} onClose={onClose} saving={saving} setSaving={setSaving} {...rest} />}
    </Sheet>
  );
}

/** Uploads the pictures one after another. Returns what went wrong, if anything did. */
async function uploadAll(tradeId: number, files: File[]): Promise<string | null> {
  try {
    for (const file of files) {
      const link = await screenshotUploadUrl(tradeId);
      const result = link.ok ? await uploadImage(link.data.url, file) : link;
      if (!result.ok) return result.error;
    }
    return null;
  } catch {
    // The trade itself is saved, so this must not read as if it weren't.
    return "Couldn't upload the image. Check your connection.";
  }
}

function toLocal(day: string, time: string | null, iso: string | null): string {
  if (!iso || !time) return "";
  // The Dublin calendar date, which differs from the app day after midnight.
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Dublin" }).format(new Date(iso));
  return `${date || day}T${time}`;
}

type FormProps = Omit<Props, "open"> & { saving: boolean; setSaving: (saving: boolean) => void };

function TradeForm({ trade, lists, kind: startKind = "live", onClose, onCreated, saving, setSaving }: FormProps) {
  const toast = useToast();
  const [kind, setKind] = useState<TradeKind>(trade?.kind ?? startKind);
  const [shots, setShots] = useState<File[]>([]);
  const [error, setError] = useState<string>();
  const [direction, setDirection] = useState<Direction>(trade?.direction ?? "long");
  const [source, setSource] = useState<(typeof LOGGED_SOURCES)[number]>(trade?.source === "forex" ? "forex" : "futures");
  const [tags, setTags] = useState<string[]>([]);
  const [emotions, setEmotions] = useState<string[]>([]);
  const [values, setValues] = useState({
    instrument: trade?.instrument ?? "",
    accountId: trade?.account ? String(trade.account.id) : (lists.accounts.length === 1 ? String(lists.accounts[0].id) : ""),
    entryAt: trade ? toLocal(trade.day, trade.entryTime, trade.entryAt) : "",
    exitAt: trade ? toLocal(trade.day, trade.exitTime, trade.exitAt) : "",
    entryPrice: trade?.entryPrice ?? "",
    exitPrice: trade?.exitPrice ?? "",
    stopPrice: trade?.stopPrice ?? "",
    targetPrice: trade?.targetPrice ?? "",
    size: trade?.size ?? "1",
    // A worked-out P&L stays empty, so it keeps following the prices.
    pnl: trade?.pnlAuto ? "" : (trade?.pnl ?? ""),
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

  const forex = source === "forex";
  const prices = {
    instrument: values.instrument,
    direction,
    entryPrice: typedPrice(values.entryPrice),
    exitPrice: typedPrice(values.exitPrice),
    stopPrice: typedPrice(values.stopPrice),
    targetPrice: typedPrice(values.targetPrice),
  };

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    const orNull = (value: string) => (value.trim() === "" ? null : value);
    const fields = {
      source,
      kind,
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
    setError(undefined);
    setSaving(true);
    try {
      if (trade) {
        const result = await updateTrade({ id: trade.id, ...fields });
        if (!result.ok) return setError(result.error);
        toast("Trade saved");
      } else {
        const result = await createTrade({ ...fields, tags, emotions, ...(values.comment.trim() && { comment: values.comment }) });
        if (!result.ok) return setError(result.error);
        const failed = await uploadAll(result.data.id, shots);
        if (failed) toast(`Trade logged, but not every screenshot: ${failed}`, { tone: "error" });
        else toast("Trade logged, queued for Claude's review");
        onCreated?.(result.data.id);
      }
      onClose();
    } catch {
      setError("Couldn't save the trade. Check your connection.");
    } finally {
      setSaving(false);
    }
  }

  const decimal = { figure: true, inputMode: "decimal" as const, autoComplete: "off" };
  return (
    <form id={FORM_ID} onSubmit={save} className="space-y-4">
      {error && <FieldError>{error}</FieldError>}
      <SegmentedControl name="trade-kind" legend="Type" options={TRADE_KINDS.map((value) => ({ value, label: KIND_LABELS[value] }))} value={kind} onChange={setKind} />
      <SegmentedControl name="trade-source" legend="Market" options={LOGGED_SOURCES.map((value) => ({ value, label: SOURCE_LABELS[value] }))} value={source} onChange={setSource} />
      <SegmentedControl name="trade-direction" legend="Direction" options={DIRECTIONS.map((value) => ({ value, label: DIRECTION_LABELS[value] }))} value={direction} onChange={setDirection} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Instrument" strong required placeholder={forex ? "EURUSD" : "MES"} autoCapitalize="characters" autoComplete="off" {...bind("instrument")} />
        <Field label={forex ? "Size (lots)" : "Size (contracts)"} required {...decimal} {...bind("size")} />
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
      <Field label={kind === "backtest" ? "Entry time on the chart" : "Entry time"} type="datetime-local" figure required {...bind("entryAt")} />
      <Field label="Exit time (empty while open)" type="datetime-local" figure {...bind("exitAt")} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Entry price" required {...decimal} {...bind("entryPrice")} />
        <Field label="Exit price" {...decimal} {...bind("exitPrice")} />
        <Field label="Stop" {...decimal} {...bind("stopPrice")} />
        <Field label="Target" {...decimal} {...bind("targetPrice")} />
        <Field label={`P&L before fees (${currency})`} figure autoComplete="off" {...bind("pnl")} />
        <Field label={`Fees (${currency})`} {...decimal} {...bind("fees")} />
      </div>
      {forex && <ForexLine prices={prices} size={values.size} currency={currency} typedPnl={values.pnl.trim() !== ""} />}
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
          <PickedShots files={shots} onChange={setShots} />
        </>
      )}
    </form>
  );
}

type TypedPrices = Omit<Parameters<typeof tradePips>[0], "entryPrice"> & { entryPrice: string | null };

/** What the pair and prices typed so far come to, and whether the P&L can be left empty. */
function ForexLine({ prices, size, currency, typedPnl }: { prices: TypedPrices; size: string; currency: string; typedPnl: boolean }) {
  const pair = parsePair(prices.instrument);
  if (!pair) {
    if (prices.instrument.trim().length < 6) return null;
    return <p className="text-small text-ink-2">Pips and P&amp;L are worked out for currency pairs only. Type the P&amp;L for this one.</p>;
  }
  const { entryPrice } = prices;
  if (entryPrice === null) return null;
  const pips = tradePips({ ...prices, entryPrice });
  const lots = typedPrice(size);
  const pnl = lots === null ? null : forexPnl({ ...prices, entryPrice, size: lots, currency });
  const parts = [
    pips?.result != null && `Result ${formatPips(pips.result)}`,
    pips?.risk != null && `risk ${pips.risk.toFixed(1)}`,
    pips?.target != null && `target ${pips.target.toFixed(1)}`,
  ].filter(Boolean);
  const canWorkOut = currency === pair.base || currency === pair.quote;
  return (
    <div className="text-small space-y-1 text-ink-2" aria-live="polite">
      {parts.length > 0 && <p className="mono">{parts.join(" · ")}</p>}
      {!typedPnl && pnl !== null && <p>P&amp;L left empty: worked out as {formatPnl(pnl, currency)}.</p>}
      {!typedPnl && !canWorkOut && <p>{pair.base}{pair.quote} can&apos;t be worked out in {currency}, so type the P&amp;L.</p>}
    </div>
  );
}

/** Pictures to upload once the trade is saved. */
function PickedShots({ files, onChange }: { files: File[]; onChange: (files: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div role="group" aria-label="Screenshots" className="space-y-2">
      <p aria-hidden className="text-label text-ink-3">Screenshots</p>
      {files.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 desk:grid-cols-3">
          {files.map((file, index) => (
            <li key={`${file.name}-${file.lastModified}-${index}`} className="relative">
              <Preview file={file} alt={`Screenshot ${index + 1} to add`} />
              <IconButton
                label={`Remove screenshot ${index + 1}`}
                onClick={() => onChange(files.filter((_, i) => i !== index))}
                icon={<X aria-hidden strokeWidth={1.75} className="size-5" />}
                className="absolute right-1 top-1 bg-surface"
              />
            </li>
          ))}
        </ul>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        aria-label="Choose screenshots"
        className="hidden"
        onChange={(e) => {
          onChange([...files, ...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      <Button variant="quiet" onClick={() => input.current?.click()}>
        <ImagePlus aria-hidden strokeWidth={1.75} className="size-4" />
        Add screenshots
      </Button>
    </div>
  );
}

function Preview({ file, alt }: { file: File; alt: string }) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    if (image.current) image.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={image} alt={alt} className="aspect-video w-full rounded-control border border-line object-cover" />;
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
