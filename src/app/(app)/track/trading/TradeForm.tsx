"use client";

import { Calculator } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/Button";
import { useCalm } from "@/components/Calm";
import { Chip } from "@/components/Chip";
import { Field, FieldError } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { forexPnl, formatPips, parsePair, tradePips, typedPrice } from "@/lib/forex";
import { DIRECTIONS, DIRECTION_LABELS, formatPnl, KIND_LABELS, LOGGED_SOURCES, SOURCE_LABELS, TRADE_KINDS, type Direction, type TradeKind } from "@/lib/trading";
import { AFTER_WRAP_UP } from "@/lib/trading-calm";
import { createTrade, updateTrade } from "@/server/actions/trading";
import { SolanaForm } from "./Solana";
import type { PlanRow } from "@/server/services/trade-plans";
import type { TradeView, TradingLists } from "@/server/services/trading";
import { InstrumentField, keepInstrument, usualSource } from "./InstrumentField";
import { PickedShots, useNewShots } from "./NewShots";
import { PositionSizeSheet } from "./PositionSize";
import { StopLine } from "./StopLine";

const FORM_ID = "trade-form";

type Props = {
  open: boolean;
  onClose: () => void;
  lists: TradingLists;
  /** What a new trade starts as. */
  kind: TradeKind;
  /** Its day while no entry time is given. Left out: today, which the server knows. */
  day?: string;
  /** The planned trade this one came from: its details are filled in, and saving links the two. */
  plan?: PlanRow;
  trade?: TradeView;
  /** The account a new trade starts in. */
  account?: { id: number; source: (typeof LOGGED_SOURCES)[number] };
  onCreated?: (id: number, onClock: boolean) => void;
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
      detent={trade?.source === "solana" ? undefined : "large"}
      primaryAction={{ label: saving ? "Saving…" : "Save", form: FORM_ID, working: saving }}
    >
      {open && trade?.source === "solana" && <SolanaForm id={FORM_ID} trade={trade} lists={rest.lists} setSaving={setSaving} onClose={onClose} />}
      {open && trade?.source !== "solana" && <TradeForm trade={trade} onClose={onClose} saving={saving} setSaving={setSaving} {...rest} />}
    </Sheet>
  );
}

/** Paper goes to the practice account he plays now. Otherwise the account there is, if it's the only one. */
export function startAccount(accounts: TradingLists["accounts"], kind: TradeKind, source: "futures" | "forex"): number | "" {
  if (kind === "paper") {
    const active = accounts.find((account) => account.active && account.source === source);
    if (active) return active.id;
  }
  const own = accounts.filter((account) => !account.practice);
  return own.length === 1 && own[0].source === source ? own[0].id : "";
}

function toLocal(time: string | null, iso: string | null): string {
  if (!iso || !time) return "";
  // The Dublin calendar date, which differs from the app day after midnight.
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Dublin" }).format(new Date(iso));
  return `${date}T${time}`;
}

type FormProps = Omit<Props, "open"> & { saving: boolean; setSaving: (saving: boolean) => void };

function TradeForm({ trade, plan, account, day, lists, kind: startKind, onClose, onCreated, saving, setSaving }: FormProps) {
  const toast = useToast();
  const upload = useNewShots();
  const { locked } = useCalm();
  const start = trade ?? plan;
  const [kind, setKind] = useState<TradeKind>(start?.kind ?? startKind);
  const [sizing, setSizing] = useState(false);
  const [shots, setShots] = useState<File[]>([]);
  const [error, setError] = useState<string>();
  const [direction, setDirection] = useState<Direction | null>(start?.direction ?? null);
  const [source, setSource] = useState<(typeof LOGGED_SOURCES)[number]>(start?.source === "futures" || start?.source === "forex" ? start.source : (account?.source ?? usualSource(lists.instruments)));
  const [tags, setTags] = useState<string[]>([]);
  const [emotions, setEmotions] = useState<string[]>([]);
  const [values, setValues] = useState({
    instrument: start?.instrument ?? "",
    accountId: trade ? String(trade.account?.id ?? "") : String(account?.id ?? plan?.accountId ?? startAccount(lists.accounts, kind, source)),
    day: trade?.day ?? plan?.day ?? day ?? "",
    entryAt: trade ? toLocal(trade.entryTime, trade.entryAt) : "",
    exitAt: trade ? toLocal(trade.exitTime, trade.exitAt) : "",
    entryPrice: start?.entryPrice ?? "",
    exitPrice: trade?.exitPrice ?? "",
    worstPrice: trade?.worstPrice ?? "",
    bestPrice: trade?.bestPrice ?? "",
    stopPrice: start?.stopPrice ?? "",
    targetPrice: start?.targetPrice ?? "",
    size: start?.size ?? "",
    // A worked-out P&L stays empty, so it keeps following the prices.
    pnl: trade?.pnlAuto ? "" : (trade?.pnl ?? ""),
    fees: trade?.fees === "0.00" ? "" : (trade?.fees ?? ""),
    setup: start?.setup?.name ?? "",
    lesson: trade?.lesson ?? "",
    comment: "",
  });
  /** What he saved before the wrap-up is kept as it is, unless he types another. */
  const [replacing, setReplacing] = useState(false);
  const kept = locked && !replacing && !!trade?.pnl && !trade.pnlAuto;
  const bind = (key: keyof typeof values) => ({
    id: `trade-${key}`,
    value: values[key],
    onChange: (e: { target: { value: string } }) => setValues((all) => ({ ...all, [key]: e.target.value })),
  });
  const toggle = (set: typeof setTags) => (name: string) => set((all) => (all.includes(name) ? all.filter((n) => n !== name) : [...all, name]));
  const accounts = lists.accounts.filter((account) => (account.source === source || String(account.id) === values.accountId) && (!account.practice || kind === "paper"));
  const chosen = lists.accounts.find((account) => String(account.id) === values.accountId);
  const currency = chosen?.currency ?? trade?.currency ?? "USD";
  /** Another type or market: a new trade starts in that one's account, and practice only takes paper. */
  function moveTo(nextKind: TradeKind, nextSource: typeof source) {
    setKind(nextKind);
    setSource(nextSource);
    setValues((all) => ({ ...all, instrument: keepInstrument(lists.instruments, all.instrument, nextSource), accountId: trade ? (chosen?.practice && nextKind !== "paper" ? "" : all.accountId) : String(startAccount(lists.accounts, nextKind, nextSource)) }));
  }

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
      instrument: orNull(values.instrument),
      accountId: values.accountId ? Number(values.accountId) : null,
      entryAt: orNull(values.entryAt),
      // An entry time brings its own day.
      ...(!values.entryAt && values.day && { day: values.day }),
      exitAt: orNull(values.exitAt),
      entryPrice: orNull(values.entryPrice),
      exitPrice: orNull(values.exitPrice),
      worstPrice: orNull(values.worstPrice),
      bestPrice: orNull(values.bestPrice),
      stopPrice: orNull(values.stopPrice),
      targetPrice: orNull(values.targetPrice),
      size: orNull(values.size),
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
        const uploaded = await upload(shots);
        if (!uploaded.ok) return setError(uploaded.error);
        const comment = values.comment.trim();
        const result = await createTrade({ ...fields, tags, emotions, ...(comment && { comment }), ...(plan && { planId: plan.id }) }, uploaded.images);
        if (!result.ok) return setError(result.error);
        toast("Trade logged, queued for Claude's review");
        onCreated?.(result.data.id, result.data.onClock);
      }
      pressField();
      onClose();
    } catch {
      setError("Couldn't save the trade. Check your connection.");
    } finally {
      setSaving(false);
    }
  }

  const decimal = { figure: true, inputMode: "decimal" as const, autoComplete: "off" };
  return (
    <>
      <form id={FORM_ID} onSubmit={save} className="flex flex-col gap-4">
        {error && <FieldError>{error}</FieldError>}
        {!trade && (
          <div>
            <PickedShots files={shots} onChange={setShots} />
            <p className="text-small mt-2 text-ink-2">A screenshot alone is enough. Everything below can wait.</p>
          </div>
        )}
        {plan && (
          <p className="text-small text-ink-2">
            Filled in from your plan. Its reasons, comments and screenshots come along. Already in the journal?{" "}
            <Link href={`/track/trading/plan/${plan.id}`} className="font-semibold text-accent underline">Link it on the plan&apos;s page</Link>.
          </p>
        )}
        <SegmentedControl name="trade-kind" legend="Type" hideLegend options={TRADE_KINDS.map((value) => ({ value, label: KIND_LABELS[value] }))} value={kind} onChange={(value) => moveTo(value, source)} />
        <SegmentedControl name="trade-source" legend="Market" hideLegend options={LOGGED_SOURCES.map((value) => ({ value, label: SOURCE_LABELS[value] }))} value={source} onChange={(value) => moveTo(kind, value)} />
        <SegmentedControl name="trade-direction" legend="Direction" hideLegend options={DIRECTIONS.map((value) => ({ value, label: DIRECTION_LABELS[value] }))} value={direction} onChange={setDirection} />
        <div className="grid grid-cols-2 gap-3">
          <InstrumentField id="trade-instrument" instruments={lists.instruments} source={source} value={values.instrument} onChange={(instrument) => setValues((all) => ({ ...all, instrument }))} />
          <Field label={forex ? "Lots" : "Contracts"} {...decimal} {...bind("size")} />
        </div>
        {forex && <Button variant="ghost" size="small" onClick={() => setSizing(true)} className="-my-2 -ml-3 self-start"><Calculator aria-hidden strokeWidth={1.8} className="size-4.5" />Work out the lots</Button>}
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
        <Field label={kind === "backtest" ? "Entry time on the chart" : "Entry time"} type="datetime-local" figure {...bind("entryAt")} />
        {!values.entryAt && <Field label="Day, if the time isn't known (empty is today)" type="date" figure {...bind("day")} />}
        <Field label="Exit time (empty while open)" type="datetime-local" figure {...bind("exitAt")} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Entry price" {...decimal} {...bind("entryPrice")} />
          <Field label="Exit price" {...decimal} {...bind("exitPrice")} />
          <Field label="Stop" {...decimal} {...bind("stopPrice")} />
          <Field label="Target" {...decimal} {...bind("targetPrice")} />
          {kept ? (
            <div className="flex min-w-0 flex-col items-start justify-end">
              <span className="text-field-label">P&amp;L before fees ({currency})</span>
              <span className="text-small mt-1 text-ink-2">Saved, {AFTER_WRAP_UP.toLowerCase()}</span>
              <Button variant="ghost" size="small" onClick={() => { setReplacing(true); setValues((all) => ({ ...all, pnl: "" })); }} className="-ml-3">Replace it</Button>
            </div>
          ) : (
            <Field label={`P&L before fees (${currency})`} figure autoComplete="off" {...bind("pnl")} />
          )}
          <Field label={`Fees (${currency})`} {...decimal} {...bind("fees")} />
        </div>
        {(chosen?.wantsRange || values.worstPrice || values.bestPrice) && (
          <div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Worst price" {...decimal} {...bind("worstPrice")} />
              <Field label="Best price" {...decimal} {...bind("bestPrice")} />
            </div>
            <p className="text-small mt-1.5 text-ink-2">While it was open. This account’s rules look at open profit and loss.</p>
          </div>
        )}
        {!values.exitAt && !values.exitPrice && <StopLine accountId={chosen?.practice ? chosen.id : null} market={{ source, kind, accountId: chosen?.id ?? null }} instrument={values.instrument} direction={direction} entryPrice={prices.entryPrice} stopPrice={prices.stopPrice} size={typedPrice(values.size)} />}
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
          </>
        )}
      </form>
      <PositionSizeSheet
        open={sizing}
        kind={kind}
        instruments={lists.instruments}
        accountId={chosen?.id ?? null}
        onClose={() => setSizing(false)}
        from={{ instrument: values.instrument, entryPrice: values.entryPrice, stopPrice: values.stopPrice, direction }}
        onUse={(sized) => setValues((all) => ({ ...all, ...sized }))}
      />
    </>
  );
}

/** What the pair and prices typed so far come to, and whether the P&L can be left empty. */
function ForexLine({ prices, size, currency, typedPnl }: { prices: Parameters<typeof tradePips>[0]; size: string; currency: string; typedPnl: boolean }) {
  const { locked } = useCalm();
  const instrument = prices.instrument ?? "";
  const pair = parsePair(instrument);
  if (!pair) {
    if (instrument.trim().length < 6) return null;
    return <p className="text-small text-ink-2">Pips and P&amp;L are worked out for currency pairs only. Type the P&amp;L for this one.</p>;
  }
  if (prices.entryPrice === null) return null;
  const pips = tradePips(prices);
  const pnl = forexPnl({ ...prices, size: typedPrice(size), currency });
  const parts = [
    pips?.result != null && !locked && `Result ${formatPips(pips.result)}`,
    pips?.risk != null && `risk ${pips.risk.toFixed(1)}`,
    pips?.target != null && `target ${pips.target.toFixed(1)}`,
  ].filter(Boolean);
  const canWorkOut = currency === pair.base || currency === pair.quote;
  return (
    <div className="text-small row flex flex-col gap-1 rounded-field px-4 py-3 text-ink-2" aria-live="polite">
      {parts.length > 0 && <p className="mono">{parts.join(" · ")}</p>}
      {!typedPnl && pnl !== null && <p>P&amp;L left empty: {locked ? "worked out from the prices" : <>worked out as {formatPnl(pnl, currency)}</>}.</p>}
      {!typedPnl && !canWorkOut && <p>{pair.base}{pair.quote} can&apos;t be worked out in {currency}, so type the P&amp;L.</p>}
    </div>
  );
}

export function ChipGroup({ legend, options, selected, onToggle }: { legend: string; options: string[]; selected: string[]; onToggle: (name: string) => void }) {
  if (options.length === 0) return null;
  return (
    <div role="group" aria-label={legend}>
      <p aria-hidden className="text-field-label mb-1.5">{legend}</p>
      <div className="flex flex-wrap gap-2">
        {options.map((name) => (
          <Chip key={name} selected={selected.includes(name)} onClick={() => onToggle(name)}>
            {name}
          </Chip>
        ))}
      </div>
    </div>
  );
}
