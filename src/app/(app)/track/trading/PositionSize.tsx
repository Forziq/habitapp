"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/Button";
import { useCalm } from "@/components/Calm";
import { Field } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { useOpenKey } from "@/components/useSheetDialog";
import { useToast } from "@/components/Toast";
import { shortDate } from "@/lib/dates";
import { typedPrice } from "@/lib/forex";
import { ACCOUNT_CURRENCIES, dailyRate, DEFAULT_POSITION_SIZING, isGold, parseSized, positionSize, PROBLEMS, sideOf, type PositionSizing, type Size } from "@/lib/position-size";
import { formatMoney } from "@/lib/money";
import { minorToDecimal, type Direction, type TradeKind } from "@/lib/trading";
import { updateSettings } from "@/server/actions/settings";
import { startSizing } from "@/server/actions/trading";
import type { TradingLists } from "@/server/services/trading";
import { InstrumentField } from "./InstrumentField";
import { StopLine } from "./StopLine";
import type { SizingStart } from "@/server/services/position-size";

/** What the trade being written has already. */
type From = { instrument: string; entryPrice: string; stopPrice: string; direction: Direction | null };
/** What goes back into it: the prices only when they were used. */
export type SizedTrade = { size: string; instrument: string; entryPrice?: string; stopPrice?: string };

type Props = {
  open: boolean;
  onClose: () => void;
  from?: From;
  onUse: (sized: SizedTrade) => void;
  instruments: TradingLists["instruments"];
  /** The account the trade would go to. */
  accountId?: number | null;
  /** What the trade is: live and paper sizes are told apart. */
  kind: TradeKind;
};

const money = (amount: number, currency: string) => new Intl.NumberFormat("en-GB", { style: "currency", currency, currencyDisplay: "narrowSymbol" }).format(amount);

/** Works out the lots from the stop and what may be lost. The balance and the risk are remembered. */
export function PositionSizeSheet(props: Props) {
  // Starts from the trade as it is each time it opens.
  return <Calculator key={useOpenKey(props.open)} {...props} />;
}

function Calculator({ open, onClose, from, onUse, instruments, accountId = null, kind }: Props) {
  const toast = useToast();
  const { locked } = useCalm();
  const [start, setStart] = useState<SizingStart | null>(null);
  const loading = useRef<Promise<SizingStart | null>>(null);
  const [by, setBy] = useState<"prices" | "distance">("prices");
  // Only what was typed here, so what is remembered can still come in underneath.
  const [typed, setTyped] = useState<Partial<Record<"instrument" | "entryPrice" | "stopPrice" | "distance" | "balance" | "risk" | "ounces" | "rate", string>> & Partial<Pick<PositionSizing, "currency" | "riskIn">>>({});

  /** Another account than the trade's, or null for a balance of his own. */
  const [picked, setPicked] = useState<number | null>();
  /** He asked to type another balance, so the field shows without the saved one. */
  const [retyping, setRetyping] = useState(false);

  useEffect(() => {
    if (!open) return;
    let gone = false;
    // Offline: everything can still be typed.
    loading.current = startSizing().then((result) => (result.ok ? result.data : null), () => null);
    loading.current.then((loaded) => !gone && setStart(loaded));
    return () => {
      gone = true;
    };
  }, [open]);

  const saved = start?.saved ?? DEFAULT_POSITION_SIZING;
  // Practice accounts take paper trades only, and the real ones live ones.
  const accounts = (start?.accounts ?? []).filter((one) => kind !== "backtest" && one.practice === (kind === "paper"));
  const account = picked === null ? undefined : (accounts.find((one) => one.accountId === (picked ?? accountId)) ?? accounts[0]);
  const values = {
    instrument: from?.instrument ?? "",
    entryPrice: from?.entryPrice ?? "",
    stopPrice: from?.stopPrice ?? "",
    distance: "",
    rate: "",
    ...saved,
    ...typed,
    balance: typed.balance ?? saved.balance ?? "",
    ...(account && {
      currency: account.currency,
      balance: minorToDecimal(account.balance, account.currency),
      // An amount kept in euro says nothing about a dollar account.
      risk: typed.risk ?? (saved.riskIn === "amount" && (typed.riskIn ?? saved.riskIn) === "amount" && saved.currency !== account.currency ? "" : saved.risk),
    }),
  };
  const { currency, riskIn } = values;
  const bind = (key: Exclude<keyof typeof values, "currency" | "riskIn">) => ({
    id: `size-${key}`,
    value: values[key],
    // A rate belongs to one pair.
    onChange: (e: { target: { value: string } }) => setTyped((all) => ({ ...all, ...(key === "instrument" && { rate: "" }), [key]: e.target.value })),
  });

  const sized = parseSized(values.instrument);
  const gold = sized !== null && isGold(sized);
  const prices = by === "prices";
  const entry = typedPrice(values.entryPrice);
  const stop = typedPrice(values.stopPrice);
  const result = positionSize({
    instrument: values.instrument,
    entryPrice: prices ? entry : null,
    stopPrice: prices ? stop : null,
    distance: prices ? null : typedPrice(values.distance),
    balance: typedPrice(values.balance),
    currency,
    riskIn,
    risk: typedPrice(values.risk),
    ounces: typedPrice(values.ounces) ?? DEFAULT_POSITION_SIZING.ounces,
    rate: typedPrice(values.rate),
    daily: start?.daily ?? null,
  });
  const size = "size" in result ? result.size : null;

  const wrongSide = prices && from?.direction && entry && stop && (from.direction === "long" ? Number(stop) > Number(entry) : Number(stop) < Number(entry));
  // The stop's own price is the rate when the account is in the pair's first currency.
  const needsRate = sized !== null && sized.quote !== currency && !(prices && sized.base === currency);
  const daily = needsRate ? dailyRate(sized.quote, currency, start?.daily ?? null) : null;

  async function remember() {
    // Closed before what was remembered came in: what was typed goes on top of that, not of the defaults.
    const before = (await loading.current)?.saved;
    if (!before) return;
    const risk = typed.risk === undefined ? null : typedPrice(typed.risk);
    // An account brings its own balance, so only a typed one is kept. An amount to risk is in the currency it was typed for.
    const kept = account ? (risk && riskIn === "amount" ? (account.currency as PositionSizing["currency"]) : before.currency) : (typed.currency ?? before.currency);
    const next: PositionSizing = {
      currency: kept,
      balance: account ? (kept === before.currency ? before.balance : null) : typed.balance === undefined ? before.balance : typedPrice(typed.balance),
      // An amount or a percentage without its number isn't a choice yet.
      ...(risk ? { riskIn, risk } : { riskIn: before.riskIn, risk: before.risk }),
      ounces: typedPrice(typed.ounces ?? "") ?? before.ounces,
    };
    if ((Object.keys(next) as (keyof PositionSizing)[]).every((key) => next[key] === before[key])) return;
    const saving = await updateSettings({ positionSizing: next }).catch(() => ({ ok: false as const, error: "Couldn’t remember your balance. Check your connection." }));
    if (!saving.ok) toast(saving.error, { tone: "error" });
  }

  function close() {
    void remember();
    onClose();
  }

  function fillIn(lots: string) {
    onUse({ size: lots, instrument: values.instrument, ...(prices && { entryPrice: values.entryPrice, stopPrice: values.stopPrice }) });
    close();
  }

  const balanceKept = locked && !account && !retyping && !!saved.balance;
  const lots = size && size.lots > 0 ? size.lots.toFixed(2) : null;
  const decimal = { figure: true, inputMode: "decimal" as const, autoComplete: "off" };
  return (
    <Sheet
      open={open}
      onClose={close}
      title="Position size"
      primaryAction={{ label: lots ? `Use ${lots} lots` : "Use these lots", disabled: !lots, onClick: () => lots && fillIn(lots) }}
    >
      <div className="flex flex-col gap-4 [&_:is(input,select)]:scroll-mt-40">
        {/* Stays in sight above the keyboard while the fields scroll. */}
        <div className="sticky top-0 z-10 -mb-2 bg-surface pb-2">
          <div aria-live="polite" className="row flex min-h-24 flex-col justify-center rounded-panel px-4 py-3">
            {size ? <Result size={size} currency={currency} gold={gold} balance={locked ? Number(values.balance) : null} /> : "problem" in result && <p className="text-sm text-ink-2">{PROBLEMS[result.problem]}</p>}
          </div>
        </div>
        {open && prices && lots && <StopLine accountId={account?.practice ? account.accountId : null} market={{ source: "forex", kind, accountId: account?.accountId ?? null }} instrument={values.instrument} direction={sideOf(entry, stop)} entryPrice={entry} stopPrice={stop} size={lots} />}
        <div className={gold ? "grid grid-cols-2 gap-3" : ""}>
          <InstrumentField id="size-instrument" instruments={instruments} source="forex" value={values.instrument} onChange={(instrument) => setTyped((all) => ({ ...all, rate: "", instrument }))} />
          {gold && <Field label="Ounces in a lot" {...decimal} {...bind("ounces")} />}
        </div>
        <SegmentedControl name="size-by" legend="Stop from" hideLegend options={[{ value: "prices", label: "Entry and stop" }, { value: "distance", label: gold ? "Distance" : "Pips" }]} value={by} onChange={setBy} />
        {prices ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Entry price" {...decimal} {...bind("entryPrice")} />
            <Field label="Stop" {...decimal} {...bind("stopPrice")} error={wrongSide ? (from?.direction === "long" ? "Above the entry of a long" : "Below the entry of a short") : undefined} />
          </div>
        ) : (
          <Field label={gold ? `Distance to the stop (${sized.quote})` : "Pips to the stop"} {...decimal} {...bind("distance")} />
        )}
        {accounts.length > 0 && (
          <div>
            <Field
              as="select"
              id="size-account"
              label="Account"
              value={account?.accountId ?? ""}
              onChange={(e) => {
                setPicked(e.target.value ? Number(e.target.value) : null);
                setTyped((all) => ({ ...all, rate: "" }));
              }}
            >
              {accounts.map((one) => <option key={one.accountId} value={one.accountId}>{one.name} · {one.stage}</option>)}
              <option value="">Another balance</option>
            </Field>
            {account && !locked && <p className="text-small mt-1.5 text-ink-2">Balance now <span className="mono text-ink">{formatMoney(account.balance, account.currency)}</span></p>}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          {balanceKept && (
            <div className="flex min-w-0 flex-col items-start justify-end">
              <span className="text-field-label">Balance</span>
              <Button variant="ghost" size="small" onClick={() => { setRetyping(true); setTyped((all) => ({ ...all, balance: "" })); }} className="-ml-3">Saved · change it</Button>
            </div>
          )}
          {!account && !balanceKept && <Field label="Balance" {...decimal} {...bind("balance")} />}
          {!account && <Field as="select" id="size-currency" label="Account currency" value={currency} onChange={(e) => setTyped((all) => ({ ...all, rate: "", currency: e.target.value as PositionSizing["currency"] }))}>
            {ACCOUNT_CURRENCIES.map((code) => <option key={code} value={code}>{code}</option>)}
          </Field>}
          <Field label="Risk" {...decimal} {...bind("risk")} />
          <SegmentedControl
            name="size-risk-in"
            legend="Risk in"
            options={[{ value: "percent", label: "%" }, { value: "amount", label: currency }]}
            value={riskIn}
            // 1 % and €1 are far apart: the number starts again.
            onChange={(chosen) => setTyped((all) => ({ ...all, riskIn: chosen, risk: chosen === saved.riskIn ? saved.risk : "" }))}
          />
        </div>
        {needsRate && (
          <div>
            <Field label={`1 ${sized.quote} in ${currency}`} {...decimal} placeholder={daily ? String(Number(daily.toPrecision(5))) : undefined} {...bind("rate")} />
            {daily && start?.daily && <p className="text-small mt-1.5 text-ink-2">Left empty: the daily rate of {shortDate(start.daily.date)}.</p>}
          </div>
        )}
      </div>
    </Sheet>
  );
}

/** balance: given while amounts are out of sight, so the risk is a part of it. */
function Result({ size, currency, gold, balance }: { size: Size; currency: string; gold: boolean; balance: number | null }) {
  const { lots, units, asked, atRisk, smallest, pips, distance } = size;
  const risk = (amount: number) => (balance === null ? money(amount, currency) : balance > 0 ? `${(Math.round((amount / balance) * 1000) / 10).toLocaleString("en-GB")}%` : null);
  if (lots === 0) {
    return (
      <>
        <p className="text-title">Too small for <span className="mono">0.01</span> lots</p>
        <p className="mt-1 text-sm text-ink-2">
          {risk(smallest) ? <>That would risk <span className="mono">{risk(smallest)}</span>, over your <span className="mono">{risk(asked)}</span>.</> : "That would risk more than you asked for."}
        </p>
      </>
    );
  }
  return (
    <>
      <p className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span><span className="figure-md">{lots.toFixed(2)}</span> lots</span>
        <span className="text-sm text-ink-2"><span className="mono">{units.toLocaleString("en-GB")}</span> {gold ? "oz" : "units"}</span>
      </p>
      <p className="mt-1 text-sm text-ink-2">
        {risk(atRisk) && <>Risks <span className="mono text-ink">{risk(atRisk)}</span> of {balance === null ? <span className="mono">{risk(asked)}</span> : "the account"} · </>}<span className="mono">{pips === null ? distance.toLocaleString("en-GB") : pips.toFixed(1)}</span> {pips === null ? "away" : "pips"}
      </p>
    </>
  );
}
