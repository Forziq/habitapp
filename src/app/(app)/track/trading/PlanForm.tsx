"use client";

import { Calculator } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/Button";
import { Field, FieldError } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { typedPrice } from "@/lib/forex";
import { sideOf } from "@/lib/position-size";
import {
  DIRECTIONS,
  DIRECTION_LABELS,
  isMissedPlan,
  KIND_LABELS,
  LOGGED_SOURCES,
  PLAN_KINDS,
  PLAN_STATUSES,
  PLAN_STATUS_LABELS,
  SOURCE_LABELS,
  type Direction,
  type PlanKind,
  type PlanStatus,
  type PriceAfter,
} from "@/lib/trading";
import { createPlan, updatePlan } from "@/server/actions/trading";
import type { PlanView } from "@/server/services/trade-plans";
import type { TradingLists } from "@/server/services/trading";
import { InstrumentField, keepInstrument, usualSource } from "./InstrumentField";
import { PickedShots, useNewShots } from "./NewShots";
import { OutcomeFields } from "./PlanStatus";
import { PositionSizeSheet, type SizedTrade } from "./PositionSize";
import { StopLine } from "./StopLine";

const FORM_ID = "plan-form";

type Props = {
  open: boolean;
  onClose: () => void;
  lists: TradingLists;
  /** The day a new plan starts on. */
  day: string;
  today: string;
  /** What a new plan starts as. */
  kind: PlanKind;
  plan?: PlanView;
  /** From the position size calculator: what a new plan has already. */
  sized?: SizedTrade;
};

/** Plans a trade, or changes a plan. Comments and screenshots of a saved one are on its page. */
export function PlanSheet({ open, onClose, plan, ...rest }: Props) {
  const [saving, setSaving] = useState(false);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      locked={saving}
      title={plan ? "Edit plan" : "Plan a trade"}
      detent="large"
      primaryAction={{ label: saving ? "Saving…" : "Save", form: FORM_ID, working: saving }}
    >
      {open && <PlanForm plan={plan} onClose={onClose} saving={saving} setSaving={setSaving} {...rest} />}
    </Sheet>
  );
}

const practiceFor = (lists: TradingLists, kind: PlanKind, source: "futures" | "forex") => (kind === "paper" ? (lists.accounts.find((account) => account.active && account.source === source)?.id ?? "") : "");

type FormProps = Omit<Props, "open"> & { saving: boolean; setSaving: (saving: boolean) => void };

function PlanForm({ plan, sized, kind: startKind, lists, day, today, onClose, saving, setSaving }: FormProps) {
  const toast = useToast();
  const router = useRouter();
  const upload = useNewShots();
  const [error, setError] = useState<string>();
  const [kind, setKind] = useState<PlanKind>(plan?.kind ?? startKind);
  const [source, setSource] = useState<(typeof LOGGED_SOURCES)[number]>(plan?.source ?? (sized ? "forex" : usualSource(lists.instruments)));
  const [direction, setDirection] = useState<Direction | null>(plan?.direction ?? sideOf(typedPrice(sized?.entryPrice ?? ""), typedPrice(sized?.stopPrice ?? "")));
  const [status, setStatus] = useState<PlanStatus>(plan?.status ?? "watching");
  const [priceAfter, setPriceAfter] = useState<PriceAfter | null>(plan?.priceAfter ?? null);
  const [reason, setReason] = useState(plan?.reason ?? "");
  const [sizing, setSizing] = useState(false);
  const [shots, setShots] = useState<File[]>([]);
  const [accountId, setAccountId] = useState<number | "">(plan ? (plan.accountId ?? "") : practiceFor(lists, kind, source));
  const [values, setValues] = useState({
    day: plan?.day ?? day,
    instrument: plan?.instrument ?? sized?.instrument ?? "",
    entryPrice: plan?.entryPrice ?? sized?.entryPrice ?? "",
    stopPrice: plan?.stopPrice ?? sized?.stopPrice ?? "",
    targetPrice: plan?.targetPrice ?? "",
    size: plan?.size ?? sized?.size ?? "",
    setup: plan?.setup?.name ?? "",
    belief: plan?.belief ?? "",
    cancelIf: plan?.cancelIf ?? "",
    comment: "",
  });
  const bind = (key: keyof typeof values) => ({
    id: `plan-${key}`,
    value: values[key],
    onChange: (e: { target: { value: string } }) => setValues((all) => ({ ...all, [key]: e.target.value })),
  });

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    const orNull = (value: string) => (value.trim() === "" ? null : value);
    const fields = {
      day: values.day || today,
      kind,
      source,
      accountId: accountId === "" ? null : accountId,
      direction,
      instrument: orNull(values.instrument),
      entryPrice: orNull(values.entryPrice),
      stopPrice: orNull(values.stopPrice),
      targetPrice: orNull(values.targetPrice),
      size: orNull(values.size),
      setup: orNull(values.setup),
      belief: orNull(values.belief),
      cancelIf: orNull(values.cancelIf),
      status,
      reason: orNull(reason),
      priceAfter,
    };
    setError(undefined);
    setSaving(true);
    try {
      if (plan) {
        const result = await updatePlan({ id: plan.id, ...fields });
        if (!result.ok) return setError(result.error);
      } else {
        const uploaded = await upload(shots);
        if (!uploaded.ok) return setError(uploaded.error);
        const comment = values.comment.trim();
        const result = await createPlan({ ...fields, ...(comment && { comment }) }, uploaded.images);
        if (!result.ok) return setError(result.error);
        // Filled already: its page is where the trade is logged or linked.
        if (status === "filled") router.push(`/track/trading/plan/${result.data.id}`);
      }
      toast("Plan saved");
      pressField();
      onClose();
    } catch {
      setError("Couldn't save the plan. Check your connection.");
    } finally {
      setSaving(false);
    }
  }

  const forex = source === "forex";
  const accounts = lists.accounts.filter((account) => (account.source === source && (!account.practice || kind === "paper")) || account.id === accountId);
  const chosen = accounts.find((account) => account.id === accountId);
  /** Another type or market: a new plan starts in that one's practice account, and practice only takes paper. */
  function moveTo(nextKind: PlanKind, nextSource: typeof source) {
    setKind(nextKind);
    setSource(nextSource);
    setValues((all) => ({ ...all, instrument: keepInstrument(lists.instruments, all.instrument, nextSource) }));
    if (!plan) setAccountId(practiceFor(lists, nextKind, nextSource));
    else if (chosen?.practice && nextKind !== "paper") setAccountId("");
  }
  const decimal = { figure: true, inputMode: "decimal" as const, autoComplete: "off" };
  return (
    <>
      <form id={FORM_ID} onSubmit={save} className="flex flex-col gap-4">
        {error && <FieldError>{error}</FieldError>}
        <Field as="textarea" label="Why I believe in this trade" rows={2} maxLength={4000} {...bind("belief")} />
        <Field as="textarea" label="What would cancel the idea" rows={2} maxLength={4000} {...bind("cancelIf")} />
        <SegmentedControl name="plan-kind" legend="Type" hideLegend options={PLAN_KINDS.map((value) => ({ value, label: KIND_LABELS[value] }))} value={kind} onChange={(value) => moveTo(value, source)} />
        <SegmentedControl name="plan-source" legend="Market" hideLegend options={LOGGED_SOURCES.map((value) => ({ value, label: SOURCE_LABELS[value] }))} value={source} onChange={(value) => moveTo(kind, value)} />
        <SegmentedControl name="plan-direction" legend="Direction" hideLegend options={DIRECTIONS.map((value) => ({ value, label: DIRECTION_LABELS[value] }))} value={direction} onChange={setDirection} />
        <div className="grid grid-cols-2 gap-3">
          <InstrumentField id="plan-instrument" instruments={lists.instruments} source={source} value={values.instrument} onChange={(instrument) => setValues((all) => ({ ...all, instrument }))} />
          <Field label={forex ? "Lots" : "Contracts"} {...decimal} {...bind("size")} />
          <Field label="Entry price" {...decimal} {...bind("entryPrice")} />
          <Field label="Stop" {...decimal} {...bind("stopPrice")} />
          <Field label="Target" {...decimal} {...bind("targetPrice")} />
          <Field label="Setup" list="plan-setups" autoComplete="off" {...bind("setup")} />
        </div>
        {forex && <Button variant="ghost" size="small" onClick={() => setSizing(true)} className="-my-2 -ml-3 self-start"><Calculator aria-hidden strokeWidth={1.8} className="size-4.5" />Work out the lots</Button>}
        {accounts.length > 0 && (
          <Field as="select" id="plan-account" label="Account" value={accountId} onChange={(e) => setAccountId(e.target.value ? Number(e.target.value) : "")}>
            <option value="">None</option>
            {accounts.map((account) => <option key={account.id} value={account.id}>{account.name} ({account.currency})</option>)}
          </Field>
        )}
        {!isMissedPlan(status) && status !== "filled" && <StopLine accountId={chosen?.practice ? chosen.id : null} market={{ source, kind, accountId: chosen?.id ?? null }} instrument={values.instrument} direction={direction} entryPrice={typedPrice(values.entryPrice)} stopPrice={typedPrice(values.stopPrice)} size={typedPrice(values.size)} />}
        <datalist id="plan-setups">
          {lists.setups.map((setup) => (
            <option key={setup.id} value={setup.name} />
          ))}
        </datalist>
        <div className="grid grid-cols-2 gap-3">
          <Field as="select" id="plan-status" label="Status" value={status} onChange={(e) => setStatus(e.target.value as PlanStatus)}>
            {PLAN_STATUSES.map((value) => (
              <option key={value} value={value}>{PLAN_STATUS_LABELS[value]}</option>
            ))}
          </Field>
          <Field label="Day" type="date" figure max={today} {...bind("day")} />
        </div>
        {isMissedPlan(status) && <OutcomeFields status={status} reason={reason} onReason={setReason} priceAfter={priceAfter} onPriceAfter={setPriceAfter} />}
        {!plan && (
          <>
            <Field as="textarea" label="Comment" rows={2} maxLength={4000} {...bind("comment")} />
            <div>
              <PickedShots files={shots} onChange={setShots} />
              <p className="text-small mt-2 text-ink-2">A screenshot alone is enough. The rest can wait.</p>
            </div>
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
        onUse={(used) => setValues((all) => ({ ...all, ...used }))}
      />
    </>
  );
}
