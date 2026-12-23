"use client";

import { Plus, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/Button";
import { Field, FieldError, fieldClass } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { DRAWDOWN_KINDS, DRAWDOWN_LABELS, DRAWDOWN_NOTES, PROP_STAGES, STAGE_LABELS, type DrawdownKind, type PropStage } from "@/lib/prop-firm";
import { minorToDecimal } from "@/lib/trading";
import { saveFirmRules } from "@/server/actions/trading";
import type { AccountDetail } from "@/server/services/prop-firms";

const FORM_ID = "firm-rules-form";
type Props = { open: boolean; onClose: () => void; account: AccountDetail; today: string };

/** The rules as the firm's page has them. Everything on the account's page follows from these and the trades. */
export function RulesSheet({ open, onClose, ...rest }: Props) {
  const [saving, setSaving] = useState(false);
  return (
    <Sheet open={open} onClose={onClose} title="Firm’s rules" intro="Copy them from your firm’s rule page" detent="large" primaryAction={{ label: saving ? "Saving…" : "Save", form: FORM_ID, working: saving }}>
      {open && <RulesForm saving={saving} setSaving={setSaving} onClose={onClose} {...rest} />}
    </Sheet>
  );
}

function RulesForm({ account, today, saving, setSaving, onClose }: Omit<Props, "open"> & { saving: boolean; setSaving: (saving: boolean) => void }) {
  const toast = useToast();
  const { prop, currency } = account;
  const rules = prop?.rules;
  const amount = (minor: number | null | undefined) => (minor == null ? "" : minorToDecimal(minor, currency).replace(/\.00$/, ""));
  const [error, setError] = useState<string>();
  const [stage, setStage] = useState<PropStage>(prop?.stage ?? "evaluation");
  const [kind, setKind] = useState<DrawdownKind>(rules?.drawdownKind ?? "end_of_day");
  const [payouts, setPayouts] = useState(prop?.payoutDates ?? []);
  const [values, setValues] = useState({
    firm: prop?.firm ?? "",
    size: amount(rules?.sizeMinor),
    target: amount(rules?.targetMinor),
    dailyLoss: amount(rules?.dailyLossMinor),
    drawdown: amount(rules?.drawdownMinor),
    floorStops: amount(rules?.floorStopsMinor),
    consistency: rules?.consistencyPercent == null ? "" : String(rules.consistencyPercent),
    startedOn: prop?.startedOn ?? today,
    dayStartsAt: prop?.dayStartsAt ?? "23:00",
  });
  const bind = (key: keyof typeof values) => ({
    id: `rules-${key}`,
    value: values[key],
    autoComplete: "off",
    onChange: (event: { target: { value: string } }) => {
      setError(undefined);
      setValues((all) => ({ ...all, [key]: event.target.value }));
    },
  });
  const bindAmount = (key: keyof typeof values) => ({ ...bind(key), figure: true, inputMode: "decimal" as const, maxLength: 14 });

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    const orNull = (value: string) => value.trim() || null;
    setSaving(true);
    const result = await saveFirmRules(account.id, {
      firm: values.firm,
      stage,
      size: values.size,
      target: orNull(values.target),
      dailyLoss: orNull(values.dailyLoss),
      drawdown: values.drawdown,
      drawdownKind: kind,
      floorStops: kind === "static" ? null : orNull(values.floorStops),
      consistencyPercent: values.consistency.trim() ? Number(values.consistency.replace("%", "")) : null,
      payoutDates: payouts.filter(Boolean),
      startedOn: values.startedOn,
      dayStartsAt: values.dayStartsAt,
    });
    setSaving(false);
    if (!result.ok) return setError(result.error);
    onClose();
    pressField();
    toast("Rules saved");
  }

  return (
    <form id={FORM_ID} onSubmit={save} className="flex flex-col gap-4">
      {error && <FieldError>{error}</FieldError>}
      <Field {...bind("firm")} label="Firm" strong required maxLength={60} />
      <SegmentedControl name="rules-stage" legend="Stage" hideLegend options={PROP_STAGES.map((value) => ({ value, label: STAGE_LABELS[value] }))} value={stage} onChange={setStage} />
      <div className="grid grid-cols-2 gap-3">
        <Field {...bindAmount("size")} label={`Account size, ${currency}`} required placeholder="50000" />
        <Field {...bindAmount("target")} label="Profit target" placeholder="None" />
        <Field {...bindAmount("dailyLoss")} label="Daily loss limit" placeholder="None" />
        <Field {...bindAmount("drawdown")} label="Maximum drawdown" required placeholder="2000" />
      </div>
      <div className="flex flex-col gap-1.5">
        <SegmentedControl name="rules-drawdown" legend="The drawdown is" options={DRAWDOWN_KINDS.map((value) => ({ value, label: DRAWDOWN_LABELS[value] }))} value={kind} onChange={setKind} />
        <p className="text-small text-ink-2">{DRAWDOWN_NOTES[kind]}</p>
      </div>
      <div className="grid grid-cols-2 items-end gap-3">
        {kind !== "static" && <Field {...bindAmount("floorStops")} label="Floor stops at" placeholder="Never" />}
        <Field {...bindAmount("consistency")} label="Best day at most, %" placeholder="No rule" />
        <Field {...bind("startedOn")} label="Trades count from" type="date" figure required />
        <Field {...bind("dayStartsAt")} label="Firm’s day starts" type="time" figure required />
      </div>
      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className="text-field-label mb-1.5">Payout dates</legend>
        {payouts.map((date, index) => (
          <span key={index} className="flex gap-2">
            <input type="date" aria-label={`Payout date ${index + 1}`} value={date} onChange={(event) => setPayouts(payouts.with(index, event.target.value))} className={`${fieldClass} mono min-w-0 flex-1 appearance-none`} />
            <IconButton label={`Remove payout date ${index + 1}`} onClick={() => setPayouts(payouts.toSpliced(index, 1))} icon={<X aria-hidden strokeWidth={1.8} className="size-5" />} />
          </span>
        ))}
        <Button variant="quiet" size="small" className="self-start" onClick={() => setPayouts([...payouts, ""])}><Plus aria-hidden strokeWidth={1.8} className="size-4.5" />Add a date</Button>
      </fieldset>
    </form>
  );
}
