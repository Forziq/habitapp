"use client";

import { useState } from "react";
import { Chip } from "@/components/Chip";
import { Field, FieldError } from "@/components/Field";
import { pressField } from "@/components/shell/press";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { longDate, weekdayName } from "@/lib/dates";
import { startSession } from "@/server/actions/trading";
import type { SessionView } from "@/server/services/trading";

const FORM_ID = "next-day-form";
const MOST = [1, 2, 3, 4, 5];

/** The next trading day's plan, written ahead. How he feels is asked on the day itself. */
export function NextDaySheet({ open, onClose, session }: { open: boolean; onClose: () => void; session: SessionView }) {
  const [saving, setSaving] = useState(false);
  return (
    <Sheet open={open} onClose={onClose} locked={saving} title={`Plan ${weekdayName(session.date)}`} intro={longDate(session.date)} primaryAction={{ label: saving ? "Saving…" : "Save the plan", form: FORM_ID, working: saving }}>
      {open && <NextDayForm session={session} saving={saving} setSaving={setSaving} onClose={onClose} />}
    </Sheet>
  );
}

function NextDayForm({ session, saving, setSaving, onClose }: { session: SessionView; saving: boolean; setSaving: (saving: boolean) => void; onClose: () => void }) {
  const toast = useToast();
  const [plan, setPlan] = useState(session.plan ?? "");
  const [maxTrades, setMaxTrades] = useState(session.maxTrades);
  const [error, setError] = useState<string>();
  /** One set to more than the chips go to stays on offer. */
  const most = maxTrades && maxTrades > MOST.length ? [...MOST, maxTrades] : MOST;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError(undefined);
    setSaving(true);
    const result = await startSession({ date: session.date, side: session.side, plan: plan.trim() || null, maxTrades }, []).catch(() => ({ ok: false as const, error: "Couldn’t save the plan. Check your connection." }));
    setSaving(false);
    if (!result.ok) return setError(result.error);
    onClose();
    pressField();
    toast("Plan saved");
  }

  return (
    <form id={FORM_ID} onSubmit={save} className="flex flex-col gap-4">
      {error && <FieldError>{error}</FieldError>}
      <Field as="textarea" id="next-day-plan" label="Plan for the session" rows={3} maxLength={1000} placeholder="What you're waiting for, and what you won't trade" value={plan} onChange={(e) => setPlan(e.target.value)} />
      <div role="group" aria-label="Most trades">
        <p aria-hidden className="text-field-label mb-1.5">Most trades</p>
        <div className="flex flex-wrap gap-2">
          <Chip selected={maxTrades === null} onClick={() => setMaxTrades(null)}>No limit</Chip>
          {most.map((n) => <Chip key={n} selected={maxTrades === n} onClick={() => setMaxTrades(n)}><span className="mono">{n}</span></Chip>)}
        </div>
      </div>
    </form>
  );
}
