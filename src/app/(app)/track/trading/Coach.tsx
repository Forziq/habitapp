import { Badge } from "@/components/Badge";
import { Card, SectionLabel } from "@/components/Card";
import { instantParts, shortDate } from "@/lib/dates";
import type { CoachReview } from "@/lib/trading";
import type { TradeView } from "@/server/services/trading";

const PARTS = [
  ["wentWrong", "What went wrong"],
  ["didWell", "What you did well"],
  ["nextTime", "Do this next time"],
] as const;

/** Claude's review of a plan, a trade or a day. earlier: one from before it had these three parts. */
export function CoachSection({ coach, queued, waiting, earlier = null }: {
  coach: CoachReview | null;
  queued: boolean;
  /** Said while there is no review and none is queued. */
  waiting: string;
  earlier?: TradeView["claude"];
}) {
  return (
    <section aria-label="AI review coach" className="space-y-1.5">
      <SectionLabel trailing={(coach || earlier) && <Badge tone="accent">Added by Claude</Badge>}>AI review coach</SectionLabel>
      <Card className="space-y-3 p-4">
        {coach ? (
          <>
            {PARTS.map(([key, title]) => (
              <div key={key}>
                <h3 className="font-semibold">{title}</h3>
                <p className="whitespace-pre-line break-words">{coach[key]}</p>
              </div>
            ))}
            {coach.couldntRead && <p className="break-words text-ink-2">Couldn&apos;t read from the screenshots: {coach.couldntRead}</p>}
            <p className="text-small text-ink-2">{shortDate(instantParts(coach.reviewedAt).date)}</p>
            {queued && <p className="text-ink-2">Queued for Claude again, with what you&apos;ve added since.</p>}
          </>
        ) : (
          <p className="text-ink-2">{queued ? "Queued for Claude. Ask it to do the AI tasks and the review appears here." : waiting}</p>
        )}
        {earlier && (
          <div className="space-y-2 border-t border-line pt-3">
            <h3 className="font-semibold">Earlier review</h3>
            {earlier.flags.length > 0 && (
              <ul aria-label="Flags" className="list-disc space-y-1 pl-5">
                {earlier.flags.map((flag) => (
                  <li key={flag}>{flag}</li>
                ))}
              </ul>
            )}
            {earlier.notes && <p className="whitespace-pre-line break-words">{earlier.notes}</p>}
            {earlier.addition && <p className="whitespace-pre-line break-words text-ink-2">{earlier.addition}</p>}
            <p className="text-small text-ink-2">{shortDate(instantParts(earlier.reviewedAt).date)}</p>
          </div>
        )}
      </Card>
    </section>
  );
}
