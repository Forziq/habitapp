"use client";

import { NotebookPen } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { chipClass } from "@/components/Chip";
import { Field, FieldError } from "@/components/Field";
import { Section } from "@/components/Section";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { longDate } from "@/lib/dates";
import { NO_TRADE_LABELS, NO_TRADE_REASONS, type NoTradeReason } from "@/lib/trading";
import { saveTradingDay } from "@/server/actions/trading";
import type { DayView } from "@/server/services/trading-days";
import { PickedShots, useNewShots } from "./NewShots";
import { ShotGrid } from "./Screenshots";
import { DayNet } from "./SessionCard";

const FORM_ID = "wrap-up-form";

/** The end of a day: a comment and screenshots for the whole of it, or a quick reason for no trades. */
export function WrapUpCard({ day, isToday }: { day: DayView; isToday: boolean }) {
  const toast = useToast();
  const [writing, setWriting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [pending, start] = useTransition();
  const { wrapUp, date, side } = day;
  const written = !!wrapUp && (!!wrapUp.comment || wrapUp.screenshots.length > 0);
  const noTrades = isToday ? "No trades today" : "No trades this day";

  function pick(noTradesReason: NoTradeReason) {
    if (pending) return;
    start(async () => {
      const result = await saveTradingDay({ date, side, noTradesReason }, []);
      if (!result.ok) return void toast(result.error, { tone: "error" });
      setAsking(false);
      toast("Day saved, queued for Claude's review");
    });
  }

  return (
    <Section label="Wrap-up">
      <Card className="flex flex-col gap-4 p-5">
        {wrapUp?.noTradesReason && <p className="font-medium">No trades: {NO_TRADE_LABELS[wrapUp.noTradesReason].toLowerCase()}</p>}
        {wrapUp?.comment && <p className="whitespace-pre-line wrap-anywhere">{wrapUp.comment}</p>}
        {wrapUp && <ShotGrid shots={wrapUp.screenshots} />}
        <div className="flex flex-wrap gap-3">
          <Button variant="quiet" onClick={() => setWriting(true)} className="flex-1">
            <NotebookPen aria-hidden strokeWidth={1.8} className="size-4.5" />
            {written ? "Edit wrap-up" : "Wrap up the day"}
          </Button>
          {day.session.trades === 0 && <Button variant="quiet" onClick={() => setAsking(true)} className="flex-1">{wrapUp?.noTradesReason ? "Change the reason" : noTrades}</Button>}
        </div>
      </Card>
      <Sheet open={asking} onClose={() => setAsking(false)} title={noTrades} intro={`Sitting out counts. ${longDate(date)}`}>
        <div role="group" aria-label="Why?" className="grid grid-cols-2 gap-3">
          {NO_TRADE_REASONS.map((reason) => (
            <button key={reason} type="button" aria-pressed={wrapUp?.noTradesReason === reason} disabled={pending} onClick={() => pick(reason)} className={`${chipClass(wrapUp?.noTradesReason === reason)} min-h-18! justify-start! whitespace-normal! text-left text-base!`}>
              {NO_TRADE_LABELS[reason]}
            </button>
          ))}
        </div>
      </Sheet>
      <Sheet open={writing} onClose={() => setWriting(false)} locked={saving} title="Wrap up the day" heading="How did the day go?" intro={longDate(date)} primaryAction={{ label: saving ? "Saving…" : "Save", form: FORM_ID, working: saving }}>
        {writing && (
          <div className="flex flex-col gap-4">
            <DayNet trades={day.trades} />
            <WrapUpForm day={day} saving={saving} setSaving={setSaving} onClose={() => setWriting(false)} />
          </div>
        )}
      </Sheet>
    </Section>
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
      const result = await saveTradingDay({ date: day.date, side: day.side, comment: comment.trim() || null }, uploaded.images);
      if (!result.ok) return setError(result.error);
      pressField();
      toast("Day saved, queued for Claude's review");
      onClose();
    } catch {
      setError("Couldn't save the day. Check your connection.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form id={FORM_ID} onSubmit={save} className="flex flex-col gap-4">
      {error && <FieldError>{error}</FieldError>}
      <Field as="textarea" id="wrap-up-comment" label="In a few lines" rows={4} maxLength={4000} value={comment} onChange={(e) => setComment(e.target.value)} />
      <PickedShots files={shots} onChange={setShots} />
    </form>
  );
}
