"use client";

import { useState } from "react";
import { Field, FieldError } from "@/components/Field";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { useOpenKey } from "@/components/useSheetDialog";
import { COURIERS } from "@/lib/couriers";
import { createParcel, updateParcel } from "@/server/actions/parcels";
import type { ParcelView } from "@/server/services/parcels";

const FORM_ID = "parcel-form";

type Props = { open: boolean; onClose: () => void; parcel?: ParcelView };

/** Adds a parcel or changes one. */
export function ParcelSheet({ open, ...props }: Props) {
  const key = useOpenKey(open);
  return <ParcelForm key={key} open={open} {...props} />;
}

function ParcelForm({ open, onClose, parcel }: Props) {
  const toast = useToast();
  const [name, setName] = useState(parcel?.name ?? "");
  const [number, setNumber] = useState(parcel?.number ?? "");
  const [courier, setCourier] = useState("");
  const [date, setDate] = useState(parcel?.ownDate ?? "");
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const unknown = parcel?.issue === "courier";

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const input = { name, number: number.trim() || null, date: date || null, ...(courier && { courier: Number(courier) }) };
    const result = parcel ? await updateParcel(parcel.id, input) : await createParcel(input);
    setSaving(false);
    if (!result.ok) return setError(result.error);
    onClose();
    pressField();
    toast(parcel ? "Parcel saved" : "Parcel added");
  }

  return (
    <Sheet open={open} onClose={onClose} title={parcel ? "Edit parcel" : "Add a parcel"} primaryAction={{ label: saving ? "Saving…" : "Save", form: FORM_ID, working: saving }}>
      <form id={FORM_ID} onSubmit={save} noValidate className="flex flex-col gap-4">
        {error && <FieldError>{error}</FieldError>}
        <Field id="parcel-name" label="What is it?" strong maxLength={80} autoComplete="off" placeholder="Running shoes" data-autofocus={unknown ? undefined : true} value={name} onChange={(event) => setName(event.target.value)} />
        <Field id="parcel-number" label="Tracking number (optional)" figure maxLength={70} autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} value={number} onChange={(event) => setNumber(event.target.value)} />
        {unknown && (
          <Field as="select" id="parcel-courier" label="Courier" data-autofocus value={courier} onChange={(event) => setCourier(event.target.value)}>
            <option value="">Choose one</option>
            {COURIERS.map(({ key, name: label }) => <option key={key} value={key}>{label}</option>)}
          </Field>
        )}
        <Field id="parcel-date" label="Expected (optional)" type="date" figure value={date} onChange={(event) => setDate(event.target.value)} />
      </form>
    </Sheet>
  );
}
