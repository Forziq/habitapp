"use client";

import { Check, CircleAlert, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/Button";
import { Sheet } from "@/components/Sheet";
import { KIND_LABELS, MOOD_LABELS, PLAN_STATUS_LABELS, formatPnl, parseMoney, tradeName } from "@/lib/trading";
import type { PlanRow } from "@/server/services/trade-plans";
import type { TradingLists, TradingToday } from "@/server/services/trading";
import { PlanStatusButtons } from "../track/trading/PlanStatus";
import { SessionSheet } from "../track/trading/SessionSheet";

type Props = { trading: TradingToday; open: string | null; onPlan: () => void; onOpenPlan: (plan: PlanRow) => void; className?: string };

/** Whether today's plan is written, when New York opens, and plans still waiting. */
export function TradingStrip({ trading, open, onPlan, onOpenPlan, className = "" }: Props) {
  const { session, planDone, net, openPlans } = trading;
  const count = session.maxTrades ? `${session.trades} of ${session.maxTrades} trades` : session.trades > 0 ? `${session.trades} ${session.trades === 1 ? "trade" : "trades"}` : null;
  const result = net.map((one) => `${formatPnl(parseMoney(one.net) ?? 0, one.currency)}${one.kind === "live" ? "" : ` ${KIND_LABELS[one.kind].toLowerCase()}`}`);
  const Icon = planDone ? Check : CircleAlert;
  return (
    <section aria-label="Trading" className={`flex flex-col gap-2 ${className}`}>
      <div className={`flex items-center gap-3 rounded-[14px] border border-(--hairline) py-2.5 pl-3.5 pr-2.5 ring-1 ring-(--outline) desk:rounded-[18px] desk:py-3.5 desk:pl-4.5 desk:pr-3.5 ${planDone ? "bg-ok-soft" : "bg-warn-soft"}`}>
        <Icon aria-hidden strokeWidth={2} className={`size-6 shrink-0 ${planDone ? "text-ok-text" : "text-warn-text"}`} />
        <Link href="/track/trading" className="flex min-h-11 min-w-0 flex-1 flex-col justify-center gap-0.5 rounded-lg">
          <span className="text-[0.9375rem] font-medium">
            {planDone ? "Plan done" : "Plan not written"}
            {session.mood !== null && ` · mood ${MOOD_LABELS[session.mood].toLowerCase()}`}
          </span>
          <span className="small-mono text-ink-2">{[open && `New York open ${open}`, count, ...result].filter(Boolean).join(" · ") || "Trading journal"}</span>
        </Link>
        <button type="button" onClick={onPlan} className="row pressable h-11 shrink-0 rounded-xl px-3.5 text-sm font-medium">
          {planDone ? "Edit" : "Plan"}
        </button>
      </div>
      {openPlans.length > 0 && (
        <ul className="flex flex-col gap-2">
          {openPlans.map((plan) => (
            <li key={plan.id}>
              <button type="button" onClick={() => onOpenPlan(plan)} className="row pressable flex min-h-13 w-full items-center gap-3 rounded-[14px] px-3.5 text-left">
                <span className="min-w-0 flex-1 truncate text-[0.9375rem]">
                  <span className="font-medium">{tradeName(plan, "Planned trade")}</span>
                  <span className="text-ink-2"> · {plan.overdue ? "what happened?" : PLAN_STATUS_LABELS[plan.status].toLowerCase()}</span>
                </span>
                {plan.entryPrice && <span className="small-mono text-ink-2">{plan.entryPrice}</span>}
                <ChevronRight aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0 text-ink-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The strip stands in two places, one per layout, so its sheets live once, here. */
export function useTradingSheets(trading: TradingToday, lists: TradingLists) {
  const [planning, setPlanning] = useState(false);
  const [open, setOpen] = useState<PlanRow | null>(null);
  const sheets = (
    <>
      <SessionSheet open={planning} onClose={() => setPlanning(false)} session={trading.session} />
      <Sheet open={open !== null} onClose={() => setOpen(null)} title={open ? tradeName(open, "Planned trade") : ""} cancelLabel="Close">
        {open && (
          <div className="space-y-3">
            {open.overdue && <p className="font-semibold">What happened?</p>}
            <PlanStatusButtons plan={open} lists={lists} ask={open.overdue} onDone={() => setOpen(null)} />
            <Button variant="ghost" href={`/track/trading/plan/${open.id}`}>Open the plan</Button>
          </div>
        )}
      </Sheet>
    </>
  );
  return { sheets, onPlan: () => setPlanning(true), onOpenPlan: setOpen };
}
