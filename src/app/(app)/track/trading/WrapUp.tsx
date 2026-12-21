"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/Button";
import { Card, SectionLabel } from "@/components/Card";
import { Field, FieldError } from "@/components/Field";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { NO_TRADE_LABELS, NO_TRADE_REASONS, type NoTradeReason } from "@/lib/trading";
import { saveTradingDay } from "@/server/actions/trading";
import type { DayView } from "@/server/services/trading-days";
import { PickedShots, useNewShots } from "./NewShots";
import { ShotGrid } from "./Screenshots";

const FORM_ID = "wrap-up-form";

/** The end of a day: a comment and screenshots for the whole of it, or a quick reason for no trades. */
export function WrapUpCard({ day, isToday }: { day: DayView; isToday: boolean }) {
  const toast = useToast();
  const [writing, setWriting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [pending, start] = useTransition();
  const { wrapUp, date } = day;
  const written = !!wrapUp && (!!wrapUp.comment || wrapUp.screenshots.length > 0);
  const noTrades = isToday ? "No trades today" : "No trades this day";

  function pick(noTradesReason: NoTradeReason) {
    if (pending) return;
    start(async () => {
      const result = await saveTradingDay({ date, noTradesReason }, []);
      if (!result.ok) return void toast(result.error, { tone: "error" });
      setAsking(false);
      toast("Day saved, queued for Claude's review");
    });
  }

  return (
    <section aria-label="Wrap-up" className="space-y-1.5">
      <SectionLabel>Wrap-up</SectionLabel>
      <Card className="space-y-3 p-4">
        {wrapUp?.noTradesReason && <p><span className="font-semibold">No trades: </span>{NO_TRADE_LABELS[wrapUp.noTradesReason].toLowerCase()}</p>}
        {wrapUp?.comment && <p className="whitespace-pre-line break-words">{wrapUp.comment}</p>}
        {wrapUp && <ShotGrid shots={wrapUp.screenshots} />}
        <div className="flex flex-wrap gap-2">
          {day.session.trades === 0 && <Button variant="quiet" onClick={() => setAsking(true)}>{wrapUp?.noTradesReason ? "Change the reason" : noTrades}</Button>}
          <Button variant="quiet" onClick={() => setWriting(true)}>{written ? "Edit wrap-up" : "Wrap up the day"}</Button>
        </div>
      </Card>
      <Sheet open={asking} onClose={() => setAsking(false)} title={noTrades}>
        <div className="flex flex-col gap-2">
          {NO_TRADE_REASONS.map((reason) => (
            <Button key={reason} variant="quiet" disabled={pending} onClick={() => pick(reason)}>{NO_TRADE_LABELS[reason]}</Button>
          ))}
        </div>
      </Sheet>
      <Sheet open={writing} onClose={() => setWriting(false)} locked={saving} title="Wrap up the day" primaryAction={{ label: saving ? "Saving…" : "Save", form: FORM_ID, disabled: saving }}>
        {writing && <WrapUpForm day={day} saving={saving} setSaving={setSaving} onClose={() => setWriting(false)} />}
      </Sheet>
    </section>
  );
}

function WrapUpForm({ day, saving, setSaving, onClose }: { day: DayView; saving: boolean; setSaving: (saving: boolean) => void; onClose: () => void }) {
  const toast = useToast();
  const upload = useNewShots();
  const [comment, setComment] = useState(day.wrapUp?.comment ?? "");
  const [shots, setShots] = useState<File[]>([]);
  const [error, setError] = useState<string>();

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError(undefined);
    setSaving(true);
    try {
      const uploaded = await upload(shots);
      if (!uploaded.ok) return setError(uploaded.error);
      const result = await saveTradingDay({ date: day.date, comment: comment.trim() || null }, uploaded.images);
      if (!result.ok) return setError(result.error);
      toast("Day saved, queued for Claude's review");
      onClose();
    } catch {
      setError("Couldn't save the day. Check your connection.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form id={FORM_ID} onSubmit={save} className="space-y-4">
      {error && <FieldError>{error}</FieldError>}
      <Field as="textarea" id="wrap-up-comment" label="How the day went" rows={4} maxLength={4000} value={comment} onChange={(e) => setComment(e.target.value)} />
      <PickedShots files={shots} onChange={setShots} />
    </form>
  );
}
