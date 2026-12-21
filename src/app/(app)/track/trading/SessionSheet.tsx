"use client";

import { useState, useTransition } from "react";
import { Field, FieldError } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { BIASES, BIAS_LABELS, MOODS, MOOD_LABELS, MOOD_REASON, type Bias } from "@/lib/trading";
import { startSession } from "@/server/actions/trading";
import type { SessionView } from "@/server/services/trading";

const FORM_ID = "session-form";

/** The plan for a trading day, and the one mood tap the app asks for. */
export function SessionSheet({ open, onClose, session }: { open: boolean; onClose: () => void; session: SessionView }) {
  return (
    <Sheet open={open} onClose={onClose} title="Trading session" primaryAction={{ label: "Save", form: FORM_ID }}>
      {open && <SessionForm session={session} onClose={onClose} />}
    </Sheet>
  );
}

function SessionForm({ session, onClose }: { session: SessionView; onClose: () => void }) {
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();
  const [mood, setMood] = useState<number | null>(session.mood);
  const [bias, setBias] = useState<Bias | null>(session.bias);
  const [plan, setPlan] = useState(session.plan ?? "");
  const [maxTrades, setMaxTrades] = useState(session.maxTrades === null ? "" : String(session.maxTrades));

  function save(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    startTransition(async () => {
      const result = await startSession({ date: session.date, mood, bias, plan: plan.trim() || null, maxTrades: maxTrades ? Number(maxTrades) : null });
      if (!result.ok) return setError(result.error);
      onClose();
      toast("Session saved");
    });
  }

  return (
    <form id={FORM_ID} onSubmit={save} className="space-y-4">
      {error && <FieldError>{error}</FieldError>}
      <div className="space-y-1.5">
        <SegmentedControl name="session-mood" legend="Mood before trading" options={MOODS.map((value) => ({ value, label: String(value) }))} value={mood} onChange={setMood} />
        <p className="text-small text-ink-2">
          {mood !== null && <span className="font-semibold text-ink">{MOOD_LABELS[mood]}. </span>}
          {MOOD_REASON}
        </p>
      </div>
      <Field as="textarea" id="session-plan" label="Plan" rows={4} maxLength={1000} placeholder="What you're waiting for, and what you won't trade" value={plan} onChange={(e) => setPlan(e.target.value)} />
      <SegmentedControl name="session-bias" legend="Bias" options={BIASES.map((value) => ({ value, label: BIAS_LABELS[value] }))} value={bias} onChange={setBias} />
      <Field id="session-max" label="Most trades today" type="number" min={1} max={50} inputMode="numeric" figure value={maxTrades} onChange={(e) => setMaxTrades(e.target.value)} />
    </form>
  );
}
