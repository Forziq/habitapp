"use client";

import { Check, CircleAlert, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/Button";
import { Sheet } from "@/components/Sheet";
import { KIND_LABELS, MOOD_LABELS, PLAN_STATUS_LABELS, formatPnl, tradeName } from "@/lib/trading";
import { RULE_LABELS, shortMoney } from "@/lib/prop-firm";
import type { PropAccount } from "@/server/services/prop-firms";
import type { PlanRow } from "@/server/services/trade-plans";
import type { TradingLists, TradingToday } from "@/server/services/trading";
import { PlanStatusButtons } from "../track/trading/PlanStatus";
import { SessionSheet } from "../track/trading/SessionSheet";

type Props = { trading: TradingToday; prop: PropAccount[]; open: string | null; onPlan: () => void; onOpenPlan: (plan: PlanRow) => void };

/** Whether today's plan is written, when New York opens, what each prop firm account can still lose, and plans still waiting. */
export function TradingStrip({ trading, prop, open, onPlan, onOpenPlan }: Props) {
  const { session, planDone, net, openPlans } = trading;
  const count = session.maxTrades ? `${session.trades} of ${session.maxTrades} trades` : session.trades > 0 ? `${session.trades} ${session.trades === 1 ? "trade" : "trades"}` : null;
  const result = net.map((one) => `${formatPnl(one.netMinor, one.currency)}${one.kind === "live" ? "" : ` ${KIND_LABELS[one.kind].toLowerCase()}`}`);
  const Icon = planDone ? Check : CircleAlert;
  return (
    <section aria-label="Trading" className="flex flex-col gap-2">
      <div className={`flex items-center gap-3 rounded-[14px] border border-(--hairline) py-2.5 pl-3.5 pr-2.5 ring-1 ring-(--outline) desk:rounded-[18px] desk:py-3.5 desk:pl-4.5 desk:pr-3.5 ${planDone ? "bg-ok-soft" : "bg-warn-soft"}`}>
        <Icon aria-hidden strokeWidth={2} className={`size-6 shrink-0 ${planDone ? "text-ok-text" : "text-warn"}`} />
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
      {prop.length > 0 && (
        <ul aria-label="Prop firm accounts" className="flex flex-col gap-2">
          {prop.map((account) => <PropLine key={account.id} account={account} />)}
        </ul>
      )}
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

/** The distance to today's loss limit. The drawdown floor is named too when it's closer, or when there's no daily limit. */
function PropLine({ account: { id, name, currency, status } }: { account: PropAccount }) {
  const { daily, drawdown, broken } = status;
  const floor = shortMoney(drawdown.left, currency);
  const words = broken?.rule === "drawdown" ? `${RULE_LABELS.drawdown} reached` : !daily ? "to the drawdown floor" : daily.left === 0 ? "daily loss limit reached" : `to the daily loss limit${drawdown.left < daily.left ? `, but ${floor} to the floor` : ""}`;
  const stop = broken?.rule === "drawdown" || daily?.left === 0;
  return (
    <li>
      <Link href={`/track/trading/account/${id}`} className={`row pressable flex min-h-14 items-center gap-3 rounded-[14px] px-3.5 py-2 ${stop ? "bg-danger-soft!" : ""}`}>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.9375rem] font-medium">{name}</span>
          <span className="text-small block text-ink-2">{words}</span>
        </span>
        <span className={`mono text-lg font-medium ${stop ? "text-danger" : ""}`}>{daily ? shortMoney(daily.left, currency) : floor}</span>
        <ChevronRight aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0 text-ink-3" />
      </Link>
    </li>
  );
}

/** The strip's sheets, and what opens them. */
export function useTradingSheets(trading: TradingToday, lists: TradingLists) {
  const [planning, setPlanning] = useState(false);
  const [open, setOpen] = useState<PlanRow | null>(null);
  const sheets = (
    <>
      <SessionSheet open={planning} onClose={() => setPlanning(false)} session={trading.session} />
      <Sheet
        open={open !== null}
        onClose={() => setOpen(null)}
        title={open ? tradeName(open, "Planned trade") : ""}
        intro={open?.overdue ? "What happened?" : open ? PLAN_STATUS_LABELS[open.status] : undefined}
      >
        {open && (
          <div className="flex flex-col gap-3">
            <PlanStatusButtons plan={open} lists={lists} ask={open.overdue} onDone={() => setOpen(null)} />
            <Button variant="quiet" href={`/track/trading/plan/${open.id}`}>Open the plan</Button>
          </div>
        )}
      </Sheet>
    </>
  );
  return { sheets, onPlan: () => setPlanning(true), onOpenPlan: setOpen };
}
