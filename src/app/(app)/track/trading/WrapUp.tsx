"use client";

import { Coffee, EyeOff, NotebookPen, type LucideIcon } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/Button";
import { MoneyToggle, useCalm } from "@/components/Calm";
import { Card } from "@/components/Card";
import { chipClass } from "@/components/Chip";
import { Field, FieldError } from "@/components/Field";
import { ListRow } from "@/components/ListGroup";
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
import { DayNet } from "./shared";

const FORM_ID = "wrap-up-form";

type Asked = "write" | "none" | null;

/** The two ways to end a day: a few lines about it, or a quick reason for no trades. */
export function WrapUpSheets({ day, isToday, asked, onClose }: { day: DayView; isToday: boolean; asked: Asked; onClose: () => void }) {
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [pending, start] = useTransition();
  const { wrapUp, date, side } = day;
  const { calm: { writeFirst }, locked } = useCalm();
  /** Saved just now, words first: here is what they were written without. */
  const [result, setResult] = useState(false);
  const closed = day.trades.some((trade) => trade.netMinor !== null);
  const isFirst = (writeFirst || locked) && closed && !isWritten(day);

  function pick(noTradesReason: NoTradeReason) {
    if (pending) return;
    start(async () => {
      const result = await saveTradingDay({ date, side, noTradesReason }, []);
      if (!result.ok) return void toast(result.error, { tone: "error" });
      onClose();
      toast("Day saved, queued for Claude's review");
    });
  }

  return (
    <>
      <Sheet open={asked === "none"} onClose={onClose} title={isToday ? "No trades today" : "No trades this day"} intro={`Sitting out counts. ${longDate(date)}`}>
        <div role="group" aria-label="Why?" className="grid grid-cols-2 gap-3">
          {NO_TRADE_REASONS.map((reason) => (
            <button key={reason} type="button" aria-pressed={wrapUp?.noTradesReason === reason} disabled={pending} onClick={() => pick(reason)} className={`${chipClass(wrapUp?.noTradesReason === reason)} min-h-18! justify-start! whitespace-normal! text-left text-base!`}>
              {NO_TRADE_LABELS[reason]}
            </button>
          ))}
        </div>
      </Sheet>
      {/* Saving the latest market day unlocks it. Another day's wrap-up doesn't, so there's nothing to show yet. */}
      <Sheet open={result && !locked} onClose={() => setResult(false)} title="What the day came to" intro={longDate(date)} primaryAction={{ label: "Done", onClick: () => setResult(false) }}>
        {result && <div><DayNet trades={day.trades} /><MoneyToggle className="-ml-3.5 mt-1" /></div>}
      </Sheet>
      <Sheet open={asked === "write"} onClose={onClose} locked={saving} title="Wrap up the day" heading="How did the day go?" intro={longDate(date)} primaryAction={{ label: saving ? "Saving…" : "Save", form: FORM_ID, working: saving }}>
        {asked === "write" && (
          <div className="flex flex-col gap-4">
            {isFirst ? <p className="text-small flex items-center gap-2 text-ink-2"><EyeOff aria-hidden strokeWidth={1.8} className="size-4 shrink-0" />The result shows once you’ve saved</p> : <DayNet trades={day.trades} />}
            <WrapUpForm day={day} saving={saving} setSaving={setSaving} onClose={onClose} onSaved={() => isFirst && setResult(true)} />
          </div>
        )}
      </Sheet>
    </>
  );
}

const isWritten = ({ wrapUp }: DayView) => !!wrapUp && (!!wrapUp.comment || wrapUp.screenshots.length > 0);

/** The end of a day on its own page: what he wrote about it, or why there were no trades. */
export function WrapUpCard({ day, isToday }: { day: DayView; isToday: boolean }) {
  const [asked, setAsked] = useState<Asked>(null);
  const { wrapUp } = day;
  const written = isWritten(day);
  return (
    <Section label="Wrap-up" aside={written && <Button variant="ghost" size="small" onClick={() => setAsked("write")} className="-my-3 -mr-3">Edit</Button>}>
      <Card className="flex flex-col gap-4 p-5">
        {day.closed && day.session.trades === 0 && <p className="font-medium">Market closed, no trades</p>}
        {wrapUp?.noTradesReason && !day.closed && <p className="font-medium">No trades: {NO_TRADE_LABELS[wrapUp.noTradesReason].toLowerCase()}</p>}
        {wrapUp?.comment && <p className="whitespace-pre-line wrap-anywhere">{wrapUp.comment}</p>}
        {wrapUp && <ShotGrid shots={wrapUp.screenshots} />}
        {(!written || (day.session.trades === 0 && !day.closed)) && (
          <div className="flex flex-wrap gap-3">
            {!written && (
              <Button variant="quiet" onClick={() => setAsked("write")} className="flex-1">
                <NotebookPen aria-hidden strokeWidth={1.8} className="size-4.5" />Wrap up the day
              </Button>
            )}
            {day.session.trades === 0 && !day.closed && <Button variant="quiet" onClick={() => setAsked("none")} className="flex-1">{wrapUp?.noTradesReason ? "Change the reason" : isToday ? "No trades today" : "No trades this day"}</Button>}
          </div>
        )}
      </Card>
      <WrapUpSheets day={day} isToday={isToday} asked={asked} onClose={() => setAsked(null)} />
    </Section>
  );
}

function Mark({ Icon }: { Icon: LucideIcon }) {
  return <span className="grid size-10 place-items-center rounded-field bg-row text-ink-2"><Icon aria-hidden strokeWidth={1.8} className="size-4.5" /></span>;
}

/** How today ends, as rows under its trades. */
export function WrapUpRows({ day }: { day: DayView }) {
  const [asked, setAsked] = useState<Asked>(null);
  const { wrapUp } = day;
  const written = isWritten(day);
  return (
    <>
      <ul aria-label="How today ends" className="border-t border-line first:border-t-0">
        {day.session.trades === 0 && !day.closed && (
          <ListRow leading={<Mark Icon={Coffee} />} onClick={() => setAsked("none")} disclosure title="No trades today" subtitle={wrapUp?.noTradesReason ? NO_TRADE_LABELS[wrapUp.noTradesReason] : "Say why, in one tap"} />
        )}
        <ListRow
          leading={<Mark Icon={NotebookPen} />}
          onClick={() => setAsked("write")}
          disclosure
          title={written ? "Edit wrap-up" : "Wrap up the day"}
          subtitle={written ? <span className="line-clamp-2">{wrapUp!.comment ?? "Screenshots"}</span> : "A few lines, then Claude reviews it"}
        />
      </ul>
      <WrapUpSheets day={day} isToday asked={asked} onClose={() => setAsked(null)} />
    </>
  );
}

function WrapUpForm({ day, saving, setSaving, onClose, onSaved }: { day: DayView; saving: boolean; setSaving: (saving: boolean) => void; onClose: () => void; onSaved: () => void }) {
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
      onSaved();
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
