"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/Button";
import { SectionLabel } from "@/components/Card";
import { ListGroup } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { fullDate, weekdayName } from "@/lib/dates";
import type { TradingLists } from "@/server/services/trading";
import type { DayView } from "@/server/services/trading-days";
import { CoachSection } from "../../Coach";
import { PlanSheet } from "../../PlanForm";
import { PlanListRow, TradeListRow } from "../../rows";
import { SessionCard } from "../../SessionCard";
import { TradeSheet } from "../../TradeForm";
import { WrapUpCard } from "../../WrapUp";

/** One trading day, today or past, with or without trades. Everything on it can be added and edited. */
export function DayDetail({ today, day, lists }: { today: string; day: DayView; lists: TradingLists }) {
  const router = useRouter();
  const [logging, setLogging] = useState(false);
  const [planning, setPlanning] = useState(false);
  return (
    <div className="space-y-5 desk:max-w-3xl">
      <PageHeader title={day.date === today ? "Today" : weekdayName(day.date)} back={{ href: "/track/trading", label: "Trading" }} subtitle={fullDate(day.date)} />
      <SessionCard session={day.session} title="Session" />
      <section aria-label="Planned trades" className="space-y-1.5">
        <SectionLabel>Planned trades</SectionLabel>
        {day.plans.length === 0 ? (
          <p className="px-1 text-ink-2">None.</p>
        ) : (
          <ListGroup label="Planned trades">{day.plans.map((plan, index) => <PlanListRow key={plan.id} plan={plan} index={index} />)}</ListGroup>
        )}
        <Button variant="quiet" onClick={() => setPlanning(true)}>Add plan</Button>
      </section>
      <section aria-label="Trades" className="space-y-1.5">
        <SectionLabel>Trades</SectionLabel>
        {day.trades.length === 0 ? (
          <p className="px-1 text-ink-2">None.</p>
        ) : (
          <ListGroup label="Trades">{day.trades.map((trade, index) => <TradeListRow key={trade.id} trade={trade} index={Math.min(index, 12)} />)}</ListGroup>
        )}
        <Button variant="quiet" onClick={() => setLogging(true)}>Log a trade</Button>
      </section>
      <WrapUpCard day={day} isToday={day.date === today} />
      <CoachSection coach={day.wrapUp?.coach ?? null} queued={day.wrapUp?.reviewQueued ?? false} waiting="Queued once you save the wrap-up." />

      <TradeSheet open={logging} onClose={() => setLogging(false)} lists={lists} day={day.date} onCreated={(id) => router.push(`/track/trading/${id}`)} />
      <PlanSheet open={planning} onClose={() => setPlanning(false)} lists={lists} day={day.date} today={today} />
    </div>
  );
}
