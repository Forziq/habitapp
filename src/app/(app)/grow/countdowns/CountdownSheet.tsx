"use client";

import { useState } from "react";
import { Field, FieldError } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { Toggle } from "@/components/Toggle";
import { useOpenKey } from "@/components/useSheetDialog";
import { COUNTDOWN_FORMATS, DEFAULT_NEAR, FORMAT_LABELS, NEAR_DAYS, type CountdownFormat } from "@/lib/countdowns";
import { createCountdown, deleteCountdown, restoreCountdown, updateCountdown } from "@/server/actions/countdowns";
import type { CountdownInput, CountdownView } from "@/server/services/countdowns";

const FORM_ID = "countdown-form";

type Props = { open: boolean; onClose: () => void; today: string; countdown?: CountdownView | null; /** A new one starts on Today. */ onCockpit?: boolean };

/** Adds a countdown or changes one, from its page and from Today. */
export function CountdownSheet({ open, ...props }: Props) {
  const key = useOpenKey(open);
  return <CountdownForm key={key} open={open} {...props} />;
}

function CountdownForm({ open, onClose, today, countdown, onCockpit = false }: Props) {
  const toast = useToast();
  const [name, setName] = useState(countdown?.name ?? "");
  const [date, setDate] = useState(countdown?.date ?? "");
  const [time, setTime] = useState(countdown?.time ?? "");
  const [format, setFormat] = useState<CountdownFormat>(countdown?.format ?? "days");
  const [shown, setShown] = useState(countdown?.onCockpit ?? onCockpit);
  const [near, setNear] = useState(countdown ? countdown.nearDays : DEFAULT_NEAR);
  const [yearly, setYearly] = useState(countdown?.yearly ?? false);
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const input: CountdownInput = { name, date, time: time || null, format, onCockpit: shown, nearDays: near as CountdownInput["nearDays"], yearly };
    const result = countdown ? await updateCountdown(countdown.id, input) : await createCountdown(input);
    setSaving(false);
    if (!result.ok) return setError(result.error);
    onClose();
    pressField();
    toast(countdown ? "Countdown saved" : "Countdown added");
  }

  async function remove(id: number) {
    onClose();
    const result = await deleteCountdown(id);
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast("Countdown deleted", {
      action: {
        label: "Undo",
        onClick: async () => {
          const back = await restoreCountdown(id);
          if (!back.ok) toast(back.error, { tone: "error" });
        },
      },
    });
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={countdown ? "Edit countdown" : "Add a countdown"}
      primaryAction={{ label: saving ? "Saving…" : "Save", form: FORM_ID, working: saving }}
      secondaryAction={countdown ? { label: "Delete", onClick: () => void remove(countdown.id), disabled: saving } : undefined}
    >
      <form id={FORM_ID} onSubmit={save} noValidate className="flex flex-col gap-4">
        {error && <FieldError>{error}</FieldError>}
        <Field id="countdown-name" label="Name" strong maxLength={60} autoComplete="off" placeholder="Summer holiday" data-autofocus value={name} onChange={(event) => setName(event.target.value)} />
        <div className="grid grid-cols-2 gap-3">
          <Field id="countdown-date" label="Day" type="date" figure min={yearly ? undefined : today} value={date} onChange={(event) => setDate(event.target.value)} />
          <Field id="countdown-time" label="Time (optional)" type="time" figure value={time} onChange={(event) => setTime(event.target.value)} />
        </div>
        <SegmentedControl name="countdown-format" legend="Show" options={COUNTDOWN_FORMATS.map((value) => ({ value, label: FORMAT_LABELS[value] }))} value={format} onChange={setFormat} />
        <Switch id="countdown-yearly" title="Every year" checked={yearly} onChange={setYearly} />
        <Switch id="countdown-shown" title="On Today" checked={shown} onChange={setShown} />
        {shown && (
          <Field as="select" id="countdown-near" label="Moves to the top" value={near ?? ""} onChange={(event) => setNear(event.target.value ? Number(event.target.value) : null)}>
            <option value="">Never</option>
            {NEAR_DAYS.map((days) => <option key={days} value={days}>{days === 1 ? "1 day before" : `${days} days before`}</option>)}
          </Field>
        )}
      </form>
    </Sheet>
  );
}

function Switch({ id, title, checked, onChange }: { id: string; title: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="flex min-h-11 items-center gap-3">
      <span aria-hidden className="flex-1 font-medium">{title}</span>
      <Toggle id={id} label={title} checked={checked} onChange={onChange} />
    </div>
  );
}
