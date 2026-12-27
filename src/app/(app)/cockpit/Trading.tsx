"use client";

import { CalendarOff, Check, CircleAlert, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/Button";
import { CalmSide, useCalm } from "@/components/Calm";
import { Sheet } from "@/components/Sheet";
import { journalPath, KIND_LABELS, MOOD_LABELS, PLAN_STATUS_LABELS, SOL_CURRENCY, formatPnl, tradeName } from "@/lib/trading";
import { lossesLeft } from "@/lib/prop-engine";
import { RULE_LABELS, shortMoney } from "@/lib/prop-firm";
import { AFTER_WRAP_UP } from "@/lib/trading-calm";
import { instantParts, shortDate } from "@/lib/dates";
import { nextMarketDay } from "@/lib/market-days";
import type { PracticeAccount } from "@/server/services/practice";
import type { PropAccount } from "@/server/services/prop-firms";
import type { PlanRow } from "@/server/services/trade-plans";
import type { TradingLists, TradingToday } from "@/server/services/trading";
import { PlanStatusButtons } from "../track/trading/PlanStatus";
import { SessionSheet } from "../track/trading/SessionSheet";
import { Pnl } from "../track/trading/shared";

type Props = { trading: TradingToday; /** Futures and forex are in use: without it only Solana has a line. */ main: boolean; prop: (PropAccount | PracticeAccount)[]; open: string | null; onPlan: () => void; onOpenPlan: (plan: PlanRow) => void };

/** Whether today's plan is written, when New York opens, what each prop firm account can still lose, and plans still waiting. */
export function TradingStrip({ trading, main, prop, open, onPlan, onOpenPlan }: Props) {
  const { session, planDone, net, openPlans, solana, closed } = trading;
  const shut = closed !== null && session.trades === 0;
  const count = session.maxTrades ? `${session.trades} of ${session.maxTrades} trades` : session.trades > 0 ? `${session.trades} ${session.trades === 1 ? "trade" : "trades"}` : null;
  const { hidden } = useCalm();
  const result = hidden ? [] : net.map((one) => `${formatPnl(one.netMinor, one.currency)}${one.kind === "live" ? "" : ` ${KIND_LABELS[one.kind].toLowerCase()}`}`);
  const Icon = planDone ? Check : CircleAlert;
  return (
    <section aria-label="Trading" className="flex flex-col gap-2">
      {main && shut && (
        <Link href="/track/trading" className="row pressable flex min-h-14 items-center gap-3 rounded-[14px] px-3.5 py-2 desk:rounded-[18px] desk:py-3.5">
          <CalendarOff aria-hidden strokeWidth={1.8} className="size-6 shrink-0 text-ink-2" />
          <span className="min-w-0 flex-1">
            <span className="block text-[0.9375rem] font-medium">Market closed</span>
            <span className="text-small block text-ink-2">{closed.name} · opens {shortDate(nextMarketDay(session.date))}</span>
          </span>
          <ChevronRight aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0 text-ink-3" />
        </Link>
      )}
      {main && !shut && <div className={`flex items-center gap-3 rounded-[14px] border border-(--hairline) py-2.5 pl-3.5 pr-2.5 ring-1 ring-(--outline) desk:rounded-[18px] desk:py-3.5 desk:pl-4.5 desk:pr-3.5 ${planDone ? "bg-ok-soft" : "bg-warn-soft"}`}>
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
      </div>}
      {solana && <CalmSide side="solana"><SolanaLine solana={solana} /></CalmSide>}
      {prop.length > 0 && (
        <ul aria-label="Prop firm accounts" className="flex flex-col gap-2">
          {prop.map((account) => ("practice" in account ? <PracticeLine key={account.id} account={account} /> : <PropLine key={account.id} account={account} />))}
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

/** Today's Solana trades, apart from the rest. */
function SolanaLine({ solana: { trades, netMinor } }: { solana: NonNullable<TradingToday["solana"]> }) {
  const { hidden } = useCalm();
  return (
    <Link href={journalPath("solana")} className="row pressable flex min-h-14 items-center gap-3 rounded-[14px] px-3.5 py-2">
      <span className="min-w-0 flex-1">
        <span className="block text-[0.9375rem] font-medium">Solana</span>
        <span className="text-small block text-ink-2"><span className="mono">{trades}</span> {trades === 1 ? "trade" : "trades"} today</span>
      </span>
      {!hidden && <Pnl minor={netMinor} currency={SOL_CURRENCY} className="text-lg" />}
      <ChevronRight aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0 text-ink-3" />
    </Link>
  );
}

/** What an account can still lose until the wrap-up: full losses, or the part of the limit when the risk of a trade isn't known. */
function LossesLeft({ losses, part, stop }: { losses: number | null; part: number; stop?: boolean }) {
  return <span className={`mono text-lg font-medium ${stop ? "text-danger" : ""}`}>{losses ?? `${Math.round(part * 100)}%`}</span>;
}

const leftWords = (losses: number | null) => (losses === null ? "of the limit left" : `full ${losses === 1 ? "loss" : "losses"} left`);

/** The distance to today's loss limit. The drawdown floor is named too when it's closer, or when there's no daily limit. */
function PropLine({ account: { id, name, currency, status, stops, rules } }: { account: PropAccount }) {
  const { locked } = useCalm();
  const { daily, drawdown, broken } = status;
  const floor = shortMoney(drawdown.left, currency);
  const words = broken?.rule === "drawdown" ? `${RULE_LABELS.drawdown} reached` : !daily ? "to the drawdown floor" : daily.left === 0 ? "daily loss limit reached" : `to the daily loss limit${drawdown.left < daily.left ? `, but ${floor} to the floor` : ""}`;
  const stop = broken?.rule === "drawdown" || daily?.left === 0;
  const losses = stops && (daily ? lossesLeft(daily.left, stops.risk) : stops.floor);
  const lockedWords = stop ? words : `${leftWords(losses)} ${daily ? "today" : "to the floor"}${daily && stops && losses !== null && stops.floor < losses ? `, but ${stops.floor} to the floor` : ""}`;
  return (
    <li>
      <Link href={`/track/trading/account/${id}`} className={`row pressable flex min-h-14 items-center gap-3 rounded-[14px] px-3.5 py-2 ${stop ? "bg-danger-soft!" : ""}`}>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.9375rem] font-medium">{name}</span>
          <span className="text-small block text-ink-2">{locked ? lockedWords : words}</span>
        </span>
        {locked ? <LossesLeft losses={stop ? 0 : losses} part={daily ? daily.left / daily.limit : drawdown.left / rules.drawdownMinor} stop={stop} /> : <span className={`mono text-lg font-medium ${stop ? "text-danger" : ""}`}>{daily ? shortMoney(daily.left, currency) : floor}</span>}
        <ChevronRight aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0 text-ink-3" />
      </Link>
    </li>
  );
}

/** What the practice account can still lose today, or why it's resting. */
function PracticeLine({ account: { id, name, currency, room, attempt, next, pausedUntil, stops, stage } }: { account: PracticeAccount }) {
  const { locked } = useCalm();
  const paused = attempt.state === "paused" && pausedUntil !== null;
  const words = paused ? <>paused until <span className="mono">{instantParts(pausedUntil).time}</span></> : locked && attempt.state === "passed" ? AFTER_WRAP_UP.toLowerCase() : locked ? `${leftWords(stops && stops.today)} today` : next ? `passed, start ${next.name.toLowerCase()}` : `to the ${room.rule === "drawdown" ? "floor" : "daily loss limit"}`;
  return (
    <li>
      <Link href={`/track/trading/account/${id}`} className={`row pressable flex min-h-14 items-center gap-3 rounded-[14px] border-dashed! border-ink-3! px-3.5 py-2 ${paused ? "bg-warn-soft!" : ""}`}>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.9375rem] font-medium">{name}</span>
          <span className="text-small block text-ink-2">Practice · {words}</span>
        </span>
        {attempt.state !== "passed" && (locked ? !paused && <LossesLeft losses={stops && stops.today} part={room.left / (room.rule === "drawdown" ? stage.maxLoss.limit : (attempt.stage.status.daily?.limit ?? room.left))} /> : <span className="mono text-lg font-medium">{shortMoney(room.left, currency)}</span>)}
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
