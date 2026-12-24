"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Field, FieldError } from "@/components/Field";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { useOpenKey } from "@/components/useSheetDialog";
import { stageName } from "@/lib/practice-rules";
import { copyRulesToReal } from "@/server/actions/trading";
import type { PracticeAccount } from "@/server/services/practice";
import type { TradingLists } from "@/server/services/trading";

type Props = { open: boolean; onClose: () => void; account: PracticeAccount; accounts: TradingLists["accounts"] };

/** Once he has bought one: the same rules on a real account, which only counts live trades. */
export function CopySheet(props: Props) {
  return <Copy key={useOpenKey(props.open)} {...props} />;
}

function Copy({ open, onClose, account, accounts }: Props) {
  const router = useRouter();
  const toast = useToast();
  const real = accounts.filter((one) => !one.practice && one.source === account.source && one.currency === account.currency);
  const [to, setTo] = useState("");
  const [name, setName] = useState(`${account.firm} live`);
  const [stage, setStage] = useState("0");
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  async function copy() {
    setSaving(true);
    const result = await copyRulesToReal({ id: account.id, stage: Number(stage), accountId: to ? Number(to) : null, ...(!to && { name }) });
    setSaving(false);
    if (!result.ok) return setError(result.error);
    onClose();
    toast("Rules copied");
    router.push(`/track/trading/account/${result.data.accountId}`);
  }

  return (
    <Sheet open={open} onClose={onClose} title="Copy to a real account" intro="Size, target, losses and best day. The practice account stays." primaryAction={{ label: saving ? "Copying…" : "Copy the rules", working: saving, onClick: copy }}>
      <div className="flex flex-col gap-4">
        {error && <FieldError>{error}</FieldError>}
        <Field as="select" id="copy-to" label="Account" value={to} onChange={(event) => setTo(event.target.value)}>
          <option value="">A new one</option>
          {real.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </Field>
        {!to && <Field id="copy-name" label="Its name" strong maxLength={60} autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} />}
        {account.rules.stages.length > 1 && (
          <Field as="select" id="copy-stage" label="Stage" value={stage} onChange={(event) => setStage(event.target.value)}>
            {account.rules.stages.map((_, i) => <option key={i} value={i}>{stageName(account.rules, i)}</option>)}
          </Field>
        )}
        {to && <p className="text-small text-ink-2">This replaces the rules it has now.</p>}
      </div>
    </Sheet>
  );
}
