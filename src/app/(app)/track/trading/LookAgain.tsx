"use client";

import { startTransition, useOptimistic, useState } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Section } from "@/components/Section";
import { useToast } from "@/components/Toast";
import { shortDate } from "@/lib/dates";
import { tradeName } from "@/lib/trading";
import { setTakeAgain } from "@/server/actions/trading";
import type { TradeView } from "@/server/services/trading";
import { ShotGrid } from "./Screenshots";
import { Pnl } from "./shared";

type Answer = TradeView["takeAgain"];

/** One of the week's trades with its result out of sight, until he has said whether he'd take it again. */
export function LookAgain({ trades }: { /** The ones worth most to look at first. */ trades: TradeView[] }) {
  // The one he's at stays after its answer, so its result can be read.
  const [picked, setPicked] = useState<number | null>(null);
  const waiting = trades.filter((trade) => trade.takeAgain === null);
  const trade = trades.find((one) => one.id === picked) ?? waiting[0] ?? trades[0];
  const other = waiting.find((one) => one.id !== trade?.id);
  return (
    <Section label="Look again" className="min-w-0">
      <div className="glass flex flex-col gap-3.5 rounded-panel p-5 desk:p-6">
        {trade ? <Look key={trade.id} trade={trade} onAnswer={() => setPicked(trade.id)} /> : <p className="text-sm text-ink-2">No closed trades in the last week</p>}
        {trade && trade.takeAgain !== null && other && <Button variant="quiet" onClick={() => setPicked(other.id)}>Look at another</Button>}
      </div>
    </Section>
  );
}

function Look({ trade, onAnswer }: { trade: TradeView; onAnswer: () => void }) {
  const toast = useToast();
  const [answer, showAnswer] = useOptimistic<Answer>(trade.takeAgain);
  const { coach } = trade;
  // What it looked like going in: the plan's picture, or the first of its own.
  const before = trade.plan?.screenshots.find((shot) => !shot.after) ?? trade.screenshots[0];

  function say(next: Answer) {
    onAnswer();
    startTransition(async () => {
      showAnswer(next);
      const result = await setTakeAgain(trade.id, next);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold wrap-anywhere">{tradeName(trade, "Trade")}</h3>
          <p className="text-small text-ink-2">{shortDate(trade.day)}{trade.entryTime && <> · <span className="mono">{trade.entryTime}</span></>}</p>
        </div>
        {answer ? <Pnl minor={trade.netMinor} currency={trade.currency} r={trade.r} className="text-xl" /> : <Badge tone="dashed">Result hidden</Badge>}
      </div>
      {answer ? (
        trade.screenshots.length > 0 && <ShotGrid shots={trade.screenshots} lead />
      ) : (
        before && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={before.full} alt="Screenshot of the trade" width={before.width} height={before.height} className="h-auto max-h-120 w-full rounded-field border border-line object-contain" />
        )
      )}
      {answer ? (
        <>
          {coach && (
            <div className="row flex flex-col gap-1 rounded-row p-4">
              <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="eyebrow text-ink-2!">Do this next time</h4><Badge tone="good">Added by {coach.model ? "OpenRouter" : "Claude"}</Badge></div>
              <p className="text-[0.9375rem] wrap-anywhere">{coach.nextTime}</p>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <p className="text-sm text-ink-2">{answer === "yes" ? "You’d take it again" : "You’d leave it"}</p>
            <span className="-mr-3 flex">
              <Button variant="ghost" size="small" onClick={() => say(answer === "yes" ? "no" : "yes")}>Change</Button>
              <Button variant="ghost" size="small" href={`/track/trading/${trade.id}`}>Open the trade</Button>
            </span>
          </div>
        </>
      ) : (
        <div role="group" aria-label="Would you take this one again?" className="flex flex-col gap-2.5">
          <p aria-hidden className="font-medium">Would you take this one again?</p>
          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="quiet" onClick={() => say("yes")} className="px-2!">Yes, take it</Button>
            <Button variant="quiet" onClick={() => say("no")} className="px-2!">No, leave it</Button>
          </div>
        </div>
      )}
    </>
  );
}
