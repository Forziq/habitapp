import { CircleArrowRight, CircleCheck, CircleX, ImageOff } from "lucide-react";
import { RunButton } from "@/components/Ai";
import { Badge } from "@/components/Badge";
import { Card } from "@/components/Card";
import { instantParts, shortDate } from "@/lib/dates";
import type { JobRef } from "@/lib/ai";
import type { CoachReview } from "@/lib/trading";
import type { TradeView } from "@/server/services/trading";

const PARTS = [
  { key: "wentWrong", title: "What went wrong", Icon: CircleX, tone: "text-danger" },
  { key: "didWell", title: "What you did well", Icon: CircleCheck, tone: "text-ok" },
  { key: "nextTime", title: "Do this next time", Icon: CircleArrowRight, tone: "text-accent" },
] as const;

/** The review of a plan, a trade or a day. earlier: one from before it had these three parts. */
export function CoachSection({ title = "Review coach", job, coach, queued, waiting, earlier = null }: {
  title?: string;
  /** The review to run, once there is something to review. */
  job: JobRef | null;
  coach: CoachReview | null;
  queued: boolean;
  /** Said while there is no review and none is queued. */
  waiting: string;
  earlier?: TradeView["claude"];
}) {
  const state = queued ? <Badge tone="queued">{coach || earlier ? "Queued again" : "Queued for Claude"}</Badge> : coach || earlier ? <Badge tone="good">Added by {coach?.model ? "OpenRouter" : "Claude"}</Badge> : <Badge>Not queued yet</Badge>;
  return (
    <Card as="section" aria-label={title} className="flex flex-col gap-4 p-5 desk:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-title">{title}</h2>
        {state}
      </div>
      {coach ? (
        // A review from before the latest change is on its way out, so it stands back.
        <div className={`flex flex-col gap-4 ${queued ? "row rounded-row p-4" : ""}`}>
          {queued && <span><Badge>Earlier review</Badge></span>}
          {PARTS.map(({ key, title, Icon, tone }) => (
            <div key={key} className="flex gap-3.5">
              <Icon aria-hidden strokeWidth={1.8} className={`mt-0.5 size-5 shrink-0 ${tone}`} />
              <div className="min-w-0">
                <h3 className="eyebrow text-ink-2!">{title}</h3>
                <p className="mt-0.5 whitespace-pre-line wrap-anywhere">{coach[key]}</p>
              </div>
            </div>
          ))}
          {coach.couldntRead && (
            <p className="flex gap-3.5 text-sm text-ink-2">
              <ImageOff aria-hidden strokeWidth={1.8} className="size-5 shrink-0" />
              <span className="wrap-anywhere">Couldn’t read from the screenshots: {coach.couldntRead}</span>
            </p>
          )}
          {coach.textOnly && (
            <p className="flex gap-3.5 text-sm text-ink-2">
              <ImageOff aria-hidden strokeWidth={1.8} className="size-5 shrink-0" />
              From the text only: this model can’t see screenshots.
            </p>
          )}
          <p className="text-small text-ink-2 wrap-anywhere">{[shortDate(instantParts(coach.reviewedAt).date), coach.model].filter(Boolean).join(" · ")}</p>
        </div>
      ) : (
        <p className="text-sm text-ink-2">{queued ? "It appears here once Claude has done the AI tasks." : waiting}</p>
      )}
      {queued && job && <RunButton job={job} className="self-start" />}
      {earlier && (
        <div className="row flex flex-col gap-2.5 rounded-row p-4 text-sm">
          <h3><Badge>Earlier review</Badge></h3>
          {earlier.flags.length > 0 && (
            <ul aria-label="Flags" className="list-disc space-y-1 pl-5">
              {earlier.flags.map((flag) => (
                <li key={flag}>{flag}</li>
              ))}
            </ul>
          )}
          {earlier.notes && <p className="whitespace-pre-line wrap-anywhere">{earlier.notes}</p>}
          {earlier.addition && <p className="whitespace-pre-line text-ink-2 wrap-anywhere">{earlier.addition}</p>}
          <p className="text-small text-ink-2">{shortDate(instantParts(earlier.reviewedAt).date)}</p>
        </div>
      )}
    </Card>
  );
}
