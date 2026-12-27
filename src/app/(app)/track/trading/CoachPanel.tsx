"use client";

import { ChevronLeft, ChevronRight, Sparkles } from "lucide-react";
import { useState, type ReactNode } from "react";
import { IconButton } from "@/components/IconButton";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { longDate, shortDate } from "@/lib/dates";
import { requestDayReview } from "@/server/actions/trading";
import type { TradeReview } from "@/server/services/trading";
import type { DayView } from "@/server/services/trading-days";
import { AFTER_WRAP_UP } from "@/lib/trading-calm";
import { ReviewBadge, ReviewBody, useWithheld, type Review } from "./Coach";

const NOTHING: Review = { coach: null, reviewQueued: false, reviewQueuedAt: null, reviewStopped: null };

/**
 * The coach on the journal's page: the reviews of the latest trades, and of today as a whole. A wide panel on desktop;
 * on the phone one row with the next step, which opens the rest. It starts on the newest review that is finished.
 */
export function CoachPanel({ reviews, day }: { /** Oldest first. */ reviews: TradeReview[]; day: DayView }) {
  const [open, setOpen] = useState(false);
  const [about, setAbout] = useState<"trades" | "today">(reviews.length > 0 ? "trades" : "today");
  const finished = reviews.findLastIndex((one) => one.coach !== null && !one.reviewQueued);
  const [picked, setPicked] = useState<number | null>(null);
  const known = reviews.findIndex((one) => one.tradeId === picked);
  const at = known !== -1 ? known : finished !== -1 ? finished : reviews.length - 1;
  const trade = reviews[at];
  const today = day.date;

  const review: Review = about === "trades" ? (trade ?? NOTHING) : (day.review ?? NOTHING);
  const { trades } = day.session;
  const nothing = trades === 0 && day.plans.length === 0 && !day.session.plan && day.session.mood === null;
  const body =
    about === "trades" ? (
      trade ? <ReviewBody across today={today} job={{ type: "review_trade", targetId: trade.tradeId }} review={trade} waiting="No review yet." /> : <p className="text-sm text-ink-2">Each trade is reviewed once it’s logged.</p>
    ) : (
      <ReviewBody
        across
        today={today}
        job={day.review && { type: "review_day", targetId: day.review.id }}
        review={review}
        ask={{ run: () => requestDayReview(day.date, day.side), off: nothing }}
        waiting={<>{trades === 0 ? "No trades" : <><span className="mono">{trades}</span> {trades === 1 ? "trade" : "trades"}</>} so far. It’s queued when you wrap up{nothing ? "." : ", or ask now."}</>}
      />
    );

  const pager = about === "trades" && trade && (
    <Pager
      older={at > 0 ? () => setPicked(reviews[at - 1].tradeId) : undefined}
      newer={at < reviews.length - 1 ? () => setPicked(reviews[at + 1].tradeId) : undefined}
      title={<>{trade.name} {trade.time && <span className="mono font-normal">{trade.time}</span>}</>}
      place={<><span className="mono">{at + 1}</span> of <span className="mono">{reviews.length}</span>{at === reviews.length - 1 && ", newest"}{trade.day !== today && ` · ${shortDate(trade.day)}`}</>}
    />
  );
  const tabs = (name: string) => (
    <SegmentedControl small name={name} legend="Review of" hideLegend options={[{ value: "trades", label: "Trades" }, { value: "today", label: "Today" }]} value={about} onChange={setAbout} />
  );

  const newest = finished === -1 ? (day.review?.coach && !day.review.reviewQueued ? day.review : null) : reviews[finished];
  const withheld = useWithheld(newest?.coach);
  const shown: Review = newest ?? reviews[reviews.length - 1] ?? day.review ?? NOTHING;
  return (
    <>
      <section aria-label="Review coach" className="glass glass-strong flex flex-col gap-4.5 rounded-panel p-6 max-desk:hidden">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5">
          <h2 className="text-[1.375rem] font-semibold leading-7 tracking-[-0.02em]">Review coach</h2>
          <span className="-ml-3 mr-auto"><ReviewBadge {...review} /></span>
          <span className="flex items-center gap-2">
            {pager && <span className="w-66">{pager}</span>}
            <span className="w-44">{tabs("coach-desk")}</span>
          </span>
        </div>
        <div className="flex min-h-18 flex-col justify-center">{body}</div>
      </section>

      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className="glass flex min-h-17 w-full items-center gap-3 rounded-panel px-3.5 py-3 text-left desk:hidden">
        <span className="grid size-10 shrink-0 place-items-center rounded-field bg-row text-ink-2"><Sparkles aria-hidden strokeWidth={1.8} className="size-5" /></span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5"><span className="text-[0.9375rem] font-medium">Review coach</span><ReviewBadge {...shown} /></span>
          <span className="text-small mt-0.5 line-clamp-2 text-ink-2">{withheld ? AFTER_WRAP_UP : newest?.coach ? newest.coach.nextTime : shown.reviewQueued ? "It appears here once Claude has done the AI tasks." : "What to do next time shows here."}</span>
        </span>
        <ChevronRight aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0 text-ink-3" />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Review coach" intro={longDate(about === "trades" && trade ? trade.day : today)}>
        <div className="flex flex-col gap-3">
          {tabs("coach-phone")}
          {pager}
          <span className="mt-1"><ReviewBadge {...review} /></span>
          {body}
        </div>
      </Sheet>
    </>
  );
}

function Pager({ older, newer, title, place }: { older?: () => void; newer?: () => void; title: ReactNode; place: ReactNode }) {
  return (
    <span className="row flex h-11 items-center rounded-button">
      <IconButton variant="plain" label="Older trade" disabled={!older} onClick={() => older?.()} icon={<ChevronLeft aria-hidden strokeWidth={1.8} className="size-4.5" />} />
      <span aria-live="polite" className="min-w-0 flex-1 text-center text-[0.8125rem] font-medium leading-[17px]">
        <span className="block truncate">{title}</span>
        <span className="block truncate text-[0.71875rem] font-normal leading-3.5 text-ink-2">{place}</span>
      </span>
      <IconButton variant="plain" label="Newer trade" disabled={!newer} onClick={() => newer?.()} icon={<ChevronRight aria-hidden strokeWidth={1.8} className="size-4.5" />} />
    </span>
  );
}
