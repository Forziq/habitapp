"use client";

import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { IconButton } from "@/components/IconButton";
import { ListGroup } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { longDate } from "@/lib/dates";
import { addDays } from "@/lib/day";
import type { TradingLists } from "@/server/services/trading";
import { dayPath, journalPath, type TradingMode } from "@/lib/trading";
import type { DayView } from "@/server/services/trading-days";
import { CoachSection } from "../../Coach";
import { PlanSheet } from "../../PlanForm";
import { PlanListRow, TradeListRow } from "../../rows";
import { DayNet, isPlanned, SessionFacts } from "../../SessionCard";
import { SessionSheet } from "../../SessionSheet";
import { netOf } from "../../shared";
import { TradeSheet } from "../../TradeForm";
import { WrapUpCard } from "../../WrapUp";

/** One trading day, today or past, with or without trades. Everything on it can be added and edited. */
export function DayDetail({ today, mode, day, lists }: { today: string; mode: TradingMode; day: DayView; lists: TradingLists }) {
  const router = useRouter();
  const [logging, setLogging] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [editing, setEditing] = useState(false);
  const { side, session, plans, trades, wrapUp, date } = day;
  /** Its trades come from the wallet: nothing is logged or planned by hand. */
  const onChain = side === "solana";
  const arrow = { "aria-hidden": true, strokeWidth: 1.8, className: "size-5" } as const;
  const none = (words: string) => <p className="glass rounded-panel p-5 text-sm text-ink-2">{words}</p>;
  const add = <Plus aria-hidden strokeWidth={2} className="size-4.5" />;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={date === today ? "Today" : longDate(date)}
        back={{ href: journalPath(side), label: onChain ? "Solana" : "Trading" }}
        subtitle={date === today ? longDate(date) : date.slice(0, 4) === today.slice(0, 4) ? undefined : date.slice(0, 4)}
        actions={
          <>
            <IconButton label="Day before" href={dayPath(side, addDays(date, -1))} icon={<ChevronLeft {...arrow} />} />
            {date < today && <IconButton label="Day after" href={dayPath(side, addDays(date, 1))} icon={<ChevronRight {...arrow} />} />}
          </>
        }
      />
      <div className="flex flex-col gap-6 desk:grid desk:grid-cols-3 desk:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          {netOf(trades).sums.length > 0 && <Card as="section" hero aria-label="Result" className="p-5 desk:p-7"><DayNet trades={trades} /></Card>}
          <Section label="Session" aside={<Button variant="ghost" size="small" onClick={() => setEditing(true)} className="-my-3 -mr-3">{isPlanned(session) ? "Edit session" : "Plan the session"}</Button>}>
            <Card className="flex flex-col gap-4 p-5"><SessionFacts session={session} /></Card>
          </Section>
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          {!onChain && <Section label="Planned trades" title="Planned" aside={<Button variant="ghost" size="small" onClick={() => setPlanning(true)} className="-my-3 -mr-3">{add}Add plan</Button>}>
            {plans.length === 0 ? none("Nothing was planned.") : <ListGroup label="Planned trades">{plans.map((plan) => <PlanListRow key={plan.id} plan={plan} />)}</ListGroup>}
          </Section>}
          <Section label="Trades" aside={!onChain && <Button variant="ghost" size="small" onClick={() => setLogging(true)} className="-my-3 -mr-3">{add}Log a trade</Button>}>
            {trades.length === 0 ? none("No trades.") : <ListGroup label="Trades">{trades.map((trade) => <TradeListRow key={trade.id} trade={trade} />)}</ListGroup>}
          </Section>
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <WrapUpCard day={day} isToday={date === today} />
          <CoachSection job={wrapUp && { type: "review_day", targetId: wrapUp.id }} coach={wrapUp?.coach ?? null} queued={wrapUp?.reviewQueued ?? false} waiting="Queued once you save the wrap-up." />
        </div>
      </div>

      <SessionSheet open={editing} onClose={() => setEditing(false)} session={session} />
      {!onChain && <TradeSheet open={logging} onClose={() => setLogging(false)} lists={lists} kind={mode} day={day.date} onCreated={(id) => router.push(`/track/trading/${id}`)} />}
      {!onChain && <PlanSheet open={planning} onClose={() => setPlanning(false)} lists={lists} day={day.date} today={today} kind={mode} />}
    </div>
  );
}
