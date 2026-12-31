"use client";

import { Split } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/Button";
import { chipClass } from "@/components/Chip";
import { EmptyState } from "@/components/EmptyState";
import { FieldError } from "@/components/Field";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { HOME_CURRENCY, MAX_AMOUNT_MINOR } from "@/lib/money";
import { splitAmount } from "@/lib/splits";
import { parseMoney } from "@/lib/trading";
import { deleteSavedSplit, pickSplitGroup, saveSplit } from "@/server/actions/money";
import type { SplitGroupItem } from "@/server/services/splits";
import { AmountField } from "./shared";
import { euro, SplitParts } from "./splits/parts";

const FORM_ID = "split-form";
const SETUP = "/track/money/splits";
const TITLE = "Split an amount";

/** What was typed, in cents. null: not an amount yet. */
function typedAmount(text: string): number | null {
  try {
    const minor = parseMoney(text);
    return minor !== null && minor > 0 && minor <= MAX_AMOUNT_MINOR ? minor : null;
  } catch {
    return null; // Too large to count.
  }
}

/** Pick a group, type an amount, see what each part gets. Keeping it is optional. */
export function SplitSheet({ open, onClose, groups, usual }: { open: boolean; onClose: () => void; groups: SplitGroupItem[]; usual: number | null }) {
  const router = useRouter();
  const toast = useToast();
  const [picked, setPicked] = useState(usual);
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const group = groups.find((one) => one.id === picked) ?? groups[0];

  if (!group) {
    return (
      <Sheet open={open} onClose={onClose} title={TITLE}>
        <EmptyState icon={Split} title="No groups yet" message="A group says how an amount is divided, like 30% tax and 70% spending." className="py-6">
          <Button href={SETUP}>Set one up</Button>
        </EmptyState>
      </Sheet>
    );
  }

  const minor = typedAmount(amount);
  const result = minor === null ? null : splitAmount(minor, group.parts);

  function pick(id: number) {
    setPicked(id);
    void pickSplitGroup(id);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    const saved = await saveSplit({ groupId: group.id, amount });
    setSaving(false);
    if (!saved.ok) return setError(saved.error);
    onClose();
    setAmount("");
    pressField();
    toast(`${group.name}: ${euro(minor ?? 0)} kept`, {
      action: {
        label: "Undo",
        onClick: async () => {
          const undone = await deleteSavedSplit(saved.data.id);
          if (!undone.ok) toast(undone.error, { tone: "error" });
        },
      },
    });
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={TITLE}
      intro={groups.length === 1 ? group.name : undefined}
      primaryAction={{ label: saving ? "Saving…" : "Save", form: FORM_ID, working: saving }}
      secondaryAction={{ label: "Edit groups", onClick: () => router.push(SETUP), disabled: saving }}
    >
      <form id={FORM_ID} onSubmit={save} noValidate className="flex flex-col gap-4">
        {error && <FieldError>{error}</FieldError>}
        {groups.length > 1 && (
          <fieldset className="min-w-0">
            <legend className="sr-only">Group</legend>
            <div className="flex flex-wrap gap-2">
              {groups.map((one) => (
                <label key={one.id} className={`${chipClass(one.id === group.id)} max-w-full cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent`}>
                  <input type="radio" name="split-group" checked={one.id === group.id} onChange={() => pick(one.id)} className="sr-only" />
                  <span className="truncate">{one.name}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <AmountField id="split-amount" value={amount} currency={HOME_CURRENCY} invalid={error !== undefined && minor === null} onChange={(value) => { setAmount(value); setError(undefined); }} />
        <SplitParts parts={group.parts.map((part, index) => ({ name: part.name, rule: part, minor: result?.parts[index].minor ?? null, short: result?.parts[index].short }))} left={result?.left ?? 0} />
      </form>
    </Sheet>
  );
}
