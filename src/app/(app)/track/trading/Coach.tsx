"use client";

import { CircleArrowRight, CircleCheck, CircleX, ImageOff, Sparkles } from "lucide-react";
import { useTransition, type ReactNode } from "react";
import { RunButton } from "@/components/Ai";
import { AfterWrapUp, useCalm } from "@/components/Calm";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { useToast } from "@/components/Toast";
import { instantParts, shortDate } from "@/lib/dates";
import type { JobRef } from "@/lib/ai";
import type { CoachReview } from "@/lib/trading";
import { saysResult } from "@/lib/trading-calm";
import { cancelReview, queueReview } from "@/server/actions/trading";
import type { ActionResult } from "@/server/actions/result";
import type { TradeView } from "@/server/services/trading";
import type { ReviewState } from "@/server/services/trading-shared";

const PARTS = [
  { key: "wentWrong", title: "What went wrong", Icon: CircleX, tone: "text-danger" },
  { key: "didWell", title: "What you did well", Icon: CircleCheck, tone: "text-ok" },
  { key: "nextTime", title: "Do this next time", Icon: CircleArrowRight, tone: "text-accent" },
] as const;

export type Review = ReviewState & { coach: CoachReview | null; /** One from before it had these three parts. */ earlier?: TradeView["claude"] };

/** Where a review stands, in a word. */
export function ReviewBadge({ coach, earlier, reviewQueued, reviewStopped }: Review) {
  if (reviewQueued) return <Badge tone="queued">{coach || earlier ? "Queued again" : "Queued for Claude"}</Badge>;
  if (reviewStopped?.by === "egor") return <Badge tone="dashed">Cancelled</Badge>;
  if (reviewStopped) return <Badge>Dismissed</Badge>;
  if (coach || earlier) return <Badge tone="good">Added by {coach?.model ? "OpenRouter" : "Claude"}</Badge>;
  return <Badge>Not queued yet</Badge>;
}

/** "15:12", with its day when that isn't the one on show. */
function Moment({ iso, today }: { iso: string; today?: string }) {
  const { date, time } = instantParts(iso);
  return <>{today !== undefined && date !== today && `${shortDate(date)}, `}<span className="mono">{time}</span></>;
}

/** Whether a review has to wait for the wrap-up: its words have an amount or an R in them. */
export function useWithheld(coach: CoachReview | null | undefined): boolean {
  const { locked } = useCalm();
  return locked && !!coach && saysResult(coach.headline, coach.wentWrong, coach.didWell, coach.nextTime);
}

/** The three parts, beside each other where there is room. */
export function CoachParts({ coach, across }: { coach: CoachReview; across?: boolean }) {
  if (useWithheld(coach)) return <AfterWrapUp className="self-start" />;
  return (
    <div className="flex flex-col gap-4">
      <div className={`flex flex-col gap-4 ${across ? "desk:grid desk:grid-cols-3 desk:gap-0 desk:divide-x desk:divide-line" : ""}`}>
        {PARTS.map(({ key, title, Icon, tone }, i) => (
          <div key={key} className={`flex gap-3 ${across ? `desk:px-6 ${i === 0 ? "desk:pl-0" : ""}` : ""}`}>
            <Icon aria-hidden strokeWidth={1.8} className={`mt-0.5 size-5.5 shrink-0 ${tone}`} />
            <div className="min-w-0">
              <h3 className="eyebrow text-ink-2!">{title}</h3>
              <p className="mt-0.5 text-[0.9375rem] whitespace-pre-line wrap-anywhere">{coach[key]}</p>
            </div>
          </div>
        ))}
      </div>
      {coach.couldntRead && (
        <p className="flex gap-3 text-sm text-ink-2">
          <ImageOff aria-hidden strokeWidth={1.8} className="size-5 shrink-0" />
          <span className="wrap-anywhere">Couldn’t read from the screenshots: {coach.couldntRead}</span>
        </p>
      )}
      {coach.textOnly && (
        <p className="flex gap-3 text-sm text-ink-2">
          <ImageOff aria-hidden strokeWidth={1.8} className="size-5 shrink-0" />
          From the text only: this model can’t see screenshots.
        </p>
      )}
    </div>
  );
}

/**
 * A review and what can be done about it: cancel one that waits, queue one again that was stopped, or ask for one.
 * A review from before the latest change is on its way out, so it stands back in a dashed box.
 */
export function ReviewBody({ job, review, waiting, ask, today, across }: {
  /** Null while there is nothing a job could be about. */
  job: JobRef | null;
  review: Review;
  /** Said while there is no review and none is queued. */
  waiting: ReactNode;
  /** Queues one from nothing, for a day before its wrap-up. off: there is nothing to go by yet. */
  ask?: { run: () => Promise<ActionResult>; off: boolean };
  today?: string;
  across?: boolean;
}) {
  const toast = useToast();
  const [pending, start] = useTransition();
  const { coach, earlier, reviewQueued, reviewQueuedAt, reviewStopped } = review;

  function run(action: () => Promise<ActionResult>, done: string, undo?: () => Promise<ActionResult>) {
    if (pending) return;
    start(async () => {
      const result = await action();
      if (!result.ok) return void toast(result.error, { tone: "error" });
      toast(done, undo && { action: { label: "Undo", onClick: async () => { const undone = await undo(); if (!undone.ok) toast(undone.error, { tone: "error" }); } } });
    });
  }

  const line = reviewQueued ? (
    coach || earlier ? <>Something changed{reviewQueuedAt && <> at <Moment iso={reviewQueuedAt} today={today} /></>}. It’s replaced once Claude has done the AI tasks.</> : <>Queued{reviewQueuedAt && <> at <Moment iso={reviewQueuedAt} today={today} /></>}. It appears here once Claude has done the AI tasks.</>
  ) : reviewStopped?.by === "egor" ? (
    "You cancelled this one."
  ) : reviewStopped?.by === "claude" ? (
    <>Claude closed it: {reviewStopped.reason}</>
  ) : coach || earlier ? null : (
    waiting
  );
  const again = job && (reviewStopped !== null) && !reviewQueued;

  return (
    <div className="flex flex-col gap-4">
      {line && (
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <p className="min-w-0 flex-1 basis-56 text-sm text-ink-2 wrap-anywhere">{line}</p>
          <div className="flex flex-wrap gap-2">
            {reviewQueued && job && <RunButton job={job} />}
            {reviewQueued && job && <Button variant="quiet" size="small" disabled={pending} onClick={() => run(() => cancelReview(job), "Review cancelled")}>Cancel</Button>}
            {again && <Button variant="quiet" size="small" disabled={pending} onClick={() => run(ask?.run ?? (() => queueReview(job)), "Queued for Claude")}>Queue it again</Button>}
            {!again && !reviewQueued && ask && !coach && (
              <Button variant="quiet" size="small" disabled={pending || ask.off} onClick={() => run(ask.run, "Queued for Claude", job ? () => cancelReview(job) : undefined)}>
                <Sparkles aria-hidden strokeWidth={1.8} className="size-4" />Ask Claude to review
              </Button>
            )}
          </div>
        </div>
      )}
      {coach && (reviewQueued || reviewStopped ? (
        <div className="flex flex-col gap-3.5 rounded-row border-[1.5px] border-dashed border-ink-3 p-4">
          <span><Badge>Earlier review</Badge></span>
          <CoachParts coach={coach} across={across} />
        </div>
      ) : (
        <CoachParts coach={coach} across={across} />
      ))}
      {earlier && <OlderReview review={earlier} />}
    </div>
  );
}

function OlderReview({ review }: { review: NonNullable<TradeView["claude"]> }) {
  const { locked } = useCalm();
  if (locked && saysResult(...review.flags, review.notes, review.addition)) return <AfterWrapUp className="self-start" />;
  return (
    <div className="row flex flex-col gap-2.5 rounded-row p-4 text-sm">
      <h3><Badge>Earlier review</Badge></h3>
      {review.flags.length > 0 && <ul aria-label="Flags" className="list-disc space-y-1 pl-5">{review.flags.map((flag) => <li key={flag}>{flag}</li>)}</ul>}
      {review.notes && <p className="whitespace-pre-line wrap-anywhere">{review.notes}</p>}
      {review.addition && <p className="whitespace-pre-line text-ink-2 wrap-anywhere">{review.addition}</p>}
      <p className="text-small text-ink-2">{shortDate(instantParts(review.reviewedAt).date)}</p>
    </div>
  );
}

/** The review of one plan, trade or day, on its own page. */
export function CoachSection({ title = "Review coach", across, ...body }: { title?: string } & Parameters<typeof ReviewBody>[0]) {
  const { coach } = body.review;
  return (
    <Card as="section" aria-label={title} className="flex flex-col gap-4 p-5 desk:p-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="text-title">{title}</h2>
        <ReviewBadge {...body.review} />
        {coach && <span className="text-small ml-auto text-ink-2 wrap-anywhere">{[shortDate(instantParts(coach.reviewedAt).date), coach.model].filter(Boolean).join(" · ")}</span>}
      </div>
      <ReviewBody {...body} across={across} />
    </Card>
  );
}
