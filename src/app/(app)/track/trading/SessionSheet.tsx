"use client";

import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { chipClass } from "@/components/Chip";
import { Field, FieldError } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { BIASES, BIAS_LABELS, MOODS, MOOD_LABELS, MOOD_REASON, type Bias } from "@/lib/trading";
import { startSession } from "@/server/actions/trading";
import type { SessionView } from "@/server/services/trading";
import { PickedShots, useNewShots } from "./NewShots";

const FORM_ID = "session-form";

/** The plan for a trading day, and the one mood tap the app asks for. */
export function SessionSheet({ open, onClose, session }: { open: boolean; onClose: () => void; session: SessionView }) {
  const [saving, setSaving] = useState(false);
  return (
    <Sheet open={open} onClose={onClose} locked={saving} title="Trading session" heading="How are you, right now?" intro="Before you trade" primaryAction={{ label: saving ? "Saving…" : session.mood === null ? "Start the session" : "Save", form: FORM_ID, working: saving }}>
      {open && <SessionForm session={session} saving={saving} setSaving={setSaving} onClose={onClose} />}
    </Sheet>
  );
}

function SessionForm({ session, saving, setSaving, onClose }: { session: SessionView; saving: boolean; setSaving: (saving: boolean) => void; onClose: () => void }) {
  const toast = useToast();
  const upload = useNewShots();
  const [error, setError] = useState<string>();
  const [mood, setMood] = useState<number | null>(session.mood);
  const [bias, setBias] = useState<Bias | null>(session.bias);
  const [plan, setPlan] = useState(session.plan ?? "");
  const [maxTrades, setMaxTrades] = useState(session.maxTrades);
  const [shots, setShots] = useState<File[]>([]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError(undefined);
    setSaving(true);
    try {
      const uploaded = await upload(shots);
      if (!uploaded.ok) return setError(uploaded.error);
      const result = await startSession({ date: session.date, side: session.side, mood, bias, plan: plan.trim() || null, maxTrades }, uploaded.images);
      if (!result.ok) return setError(result.error);
      onClose();
      pressField();
      toast("Session saved");
    } catch {
      setError("Couldn't save the session. Check your connection.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form id={FORM_ID} onSubmit={save} className="flex flex-col gap-4">
      {error && <FieldError>{error}</FieldError>}
      <fieldset>
        <legend className="sr-only">Mood before trading</legend>
        <div className="grid grid-cols-5 gap-2">
          {MOODS.map((value) => (
            <label
              key={value}
              className={`${chipClass(mood === value)} min-h-19! cursor-pointer flex-col gap-0! px-0! has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent`}
            >
              <input type="radio" name="session-mood" checked={mood === value} onChange={() => setMood(value)} className="sr-only" />
              <span className="mono text-[1.625rem] leading-8">{value}</span>
              <span className="text-[0.8125rem]">{MOOD_LABELS[value]}</span>
            </label>
          ))}
        </div>
        <p className="text-small mt-2 text-ink-2">{MOOD_REASON}</p>
      </fieldset>
      <Field as="textarea" id="session-plan" label="Plan for the session" rows={3} maxLength={1000} placeholder="What you're waiting for, and what you won't trade" value={plan} onChange={(e) => setPlan(e.target.value)} />
      <PickedShots files={shots} onChange={setShots} />
      {session.side !== "solana" && <SegmentedControl name="session-bias" legend="Bias" options={BIASES.map((value) => ({ value, label: BIAS_LABELS[value] }))} value={bias} onChange={setBias} />}
      <fieldset>
        <legend className="text-field-label mb-1.5">Most trades today</legend>
        <div className="flex items-center justify-between gap-3">
          <IconButton label="One fewer" disabled={maxTrades === null} onClick={() => setMaxTrades((n) => (n && n > 1 ? n - 1 : null))} icon={<Minus aria-hidden strokeWidth={1.8} className="size-5" />} />
          <span aria-live="polite" className="figure-md">{maxTrades ?? <span className="font-sans text-base text-ink-2">No limit</span>}</span>
          <IconButton label="One more" disabled={maxTrades === 50} onClick={() => setMaxTrades((n) => (n ?? 0) + 1)} icon={<Plus aria-hidden strokeWidth={1.8} className="size-5" />} />
        </div>
      </fieldset>
    </form>
  );
}
