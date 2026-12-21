"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/Button";
import { Card, SectionLabel } from "@/components/Card";
import { ListGroup } from "@/components/ListGroup";
import { Sheet } from "@/components/Sheet";
import { KIND_LABELS, MOOD_LABELS, formatPnl, parseMoney, tradeName } from "@/lib/trading";
import type { PlanRow } from "@/server/services/trade-plans";
import type { TradingLists, TradingToday } from "@/server/services/trading";
import { PlanSheet } from "./track/trading/PlanForm";
import { PlanStatusButtons } from "./track/trading/PlanStatus";
import { PlanListRow } from "./track/trading/rows";
import { SessionSheet } from "./track/trading/SessionSheet";

/** Today's trading at a glance: the session, how many trades, and the plans still open. Shown once the journal is in use. */
export function TradingStrip({ trading, lists, index }: { trading: TradingToday; lists: TradingLists; index: number }) {
  const [planning, setPlanning] = useState(false);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<PlanRow | null>(null);
  const { session, planDone, net, openPlans } = trading;
  const count = session.maxTrades ? `${session.trades} of ${session.maxTrades} trades` : `${session.trades} ${session.trades === 1 ? "trade" : "trades"}`;
  return (
    <Card as="section" index={index} aria-label="Trading" className="space-y-1 p-4">
      <div className="flex items-center justify-between">
        <SectionLabel>Trading</SectionLabel>
        <Link href="/track/trading" className="text-small -my-3 flex min-h-11 min-w-11 items-center justify-center rounded-control px-1 font-semibold text-accent-text hover:underline">
          Journal
        </Link>
      </div>
      <button
        type="button"
        onClick={() => setPlanning(true)}
        className="-mx-2 flex min-h-11 w-[calc(100%+1rem)] items-center gap-3 rounded-control px-2 text-left transition-colors duration-fast hover:bg-raised"
      >
        <span className="min-w-0 flex-1">
          <span className="block">{planDone ? "Plan done" : "Plan not written"}{session.mood !== null && ` · mood ${MOOD_LABELS[session.mood].toLowerCase()}`}</span>
          <span className="text-small block text-ink-2">
            {[count, ...net.map((one) => `${formatPnl(parseMoney(one.net) ?? 0, one.currency)}${one.kind === "live" ? "" : ` ${KIND_LABELS[one.kind].toLowerCase()}`}`)].join(" · ")}
          </span>
        </span>
        <span className="text-small text-accent-text">{planDone ? "Edit" : "Plan"}</span>
      </button>
      {openPlans.length > 0 && (
        <ListGroup label="Open plans">{openPlans.map((plan, i) => <PlanListRow key={plan.id} plan={plan} index={i} onClick={() => setOpen(plan)} />)}</ListGroup>
      )}
      <Button variant="quiet" className="mt-2" onClick={() => setAdding(true)}>Add plan</Button>
      <SessionSheet open={planning} onClose={() => setPlanning(false)} session={session} />
      <PlanSheet open={adding} onClose={() => setAdding(false)} lists={lists} day={session.date} today={session.date} />
      <Sheet open={open !== null} onClose={() => setOpen(null)} title={open ? tradeName(open, "Planned trade") : ""} cancelLabel="Close">
        {open && (
          <div className="space-y-3">
            {open.overdue && <p className="font-semibold">What happened?</p>}
            <PlanStatusButtons plan={open} lists={lists} ask={open.overdue} onDone={() => setOpen(null)} />
            <Button variant="ghost" href={`/track/trading/plan/${open.id}`}>Open the plan</Button>
          </div>
        )}
      </Sheet>
    </Card>
  );
}
