"use client";

import { CircleAlert } from "lucide-react";
import { useState } from "react";
import { Field, FieldError } from "@/components/Field";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { useOpenKey } from "@/components/useSheetDialog";
import { formatMoney } from "@/lib/money";
import { lossesLeft } from "@/lib/prop-engine";
import { shortMoney } from "@/lib/prop-firm";
import { minorToDecimal, parseMoney } from "@/lib/trading";
import { takePracticePayout } from "@/server/actions/trading";
import type { PracticeAccount } from "@/server/services/practice";

type Props = { open: boolean; onClose: () => void; account: PracticeAccount };

/** What a payout would do, before it's taken. */
export function PayoutSheet(props: Props) {
  return <Payout key={useOpenKey(props.open)} {...props} />;
}

function Payout({ open, onClose, account: { id, currency, payout, attempt, stops } }: Props) {
  const toast = useToast();
  const [amount, setAmount] = useState(() => (payout ? minorToDecimal(payout.most, currency).replace(/\.00$/, "") : ""));
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  if (!payout) return null;
  const taken = parseMoney(amount) ?? 0;
  const { most, least, split, floorAfter } = payout;
  const room = attempt.stage.status.balance - taken - floorAfter;
  const fits = taken > 0 && taken <= most && taken >= least;
  const tight = stops !== null && lossesLeft(room, stops.risk) === 0;

  async function take() {
    setSaving(true);
    const result = await takePracticePayout(id, amount);
    setSaving(false);
    if (!result.ok) return setError(result.error);
    onClose();
    pressField();
    toast("Practice payout taken");
  }

  const facts = [
    ["You’d get", `${formatMoney(Math.floor((taken * split) / 100), currency)}, ${split}%`],
    ["Balance afterwards", shortMoney(attempt.stage.status.balance - taken, currency)],
    ["Floor afterwards", shortMoney(floorAfter, currency)],
    ["Left to lose", shortMoney(Math.max(0, room), currency)],
  ];
  return (
    <Sheet open={open} onClose={onClose} locked={saving} title="Practice payout" intro="This is practice. No money moves." primaryAction={{ label: saving ? "Saving…" : "Take it", working: saving, disabled: !fits, onClick: take }}>
      <div className="flex flex-col gap-4">
        {error && <FieldError>{error}</FieldError>}
        <Field
          id="payout-amount"
          label={`Amount, ${currency}`}
          strong
          figure
          inputMode="decimal"
          autoComplete="off"
          value={amount}
          onChange={(event) => { setError(undefined); setAmount(event.target.value); }}
          error={taken > most ? `At most ${shortMoney(most, currency)}` : taken > 0 && taken < least ? `At least ${shortMoney(least, currency)}` : undefined}
        />
        <dl className="divide-y divide-line">
          {facts.map(([name, value]) => <div key={name} className="flex min-h-11 items-center justify-between gap-4 text-sm"><dt className="text-ink-2">{name}</dt><dd className="mono font-medium">{value}</dd></div>)}
        </dl>
        {fits && tight && <p className="flex items-start gap-2 text-sm text-warn"><CircleAlert aria-hidden strokeWidth={1.8} className="mt-px size-4.5 shrink-0" />One full loss of {shortMoney(stops!.risk, currency)} would then end the account.</p>}
      </div>
    </Sheet>
  );
}
