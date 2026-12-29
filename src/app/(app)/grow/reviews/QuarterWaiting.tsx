import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { SayToClaude } from "@/components/SayToClaude";
import { lookBackWords, QUARTER_WORDS, quarterName, reviewHref } from "@/lib/reviews";

export type Waiting = { quarter: string; answered: number; open: number };

/** A quarter that waits for its review: what to say to Claude, and how far it got. */
export function QuarterWaiting({ waiting: { quarter, answered, open }, hero, onItsPage }: { waiting: Waiting; hero?: boolean; onItsPage?: boolean }) {
  const begun = answered > 0;
  return (
    <Card as="section" hero={hero} aria-label="Quarter to review" className={`flex flex-col gap-5 p-5 ${hero ? "desk:p-8" : "desk:p-6"}`}>
      <div>
        <h2 className="eyebrow">{begun ? "Under way" : "Quarter to review"}</h2>
        {!onItsPage && <p className={hero ? "text-display mt-1" : "text-title mt-1"}>{quarterName(quarter)}</p>}
        <p className="mt-1 text-sm text-ink-2">
          {begun ? <><span className="mono">{answered}</span> answered, <span className="mono">{open}</span> to go</> : onItsPage ? "Claude asks, and keeps your answers here" : `Looks back on ${lookBackWords(quarter)}`}
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <p className="text-field-label">Say this in a chat with Claude</p>
        <SayToClaude sentence={QUARTER_WORDS} />
      </div>
      {!onItsPage && <Button href={reviewHref("quarter", quarter)} variant="quiet" className="self-start">{begun ? "See the answers" : "See the questions"}</Button>}
    </Card>
  );
}
