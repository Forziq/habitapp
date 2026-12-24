"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/Button";
import { IconButton } from "@/components/IconButton";
import { ListGroup } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { longDate, monthName, weekdayName } from "@/lib/dates";
import { addDays } from "@/lib/day";
import type { NewsFilter } from "@/lib/news";
import { dayPath, formatPnl, journalPath, shortR, SIDE_LABELS, solFigure, type TradingMode } from "@/lib/trading";
import { requestDayReview } from "@/server/actions/trading";
import type { News } from "@/server/services/news";
import type { TradingLists } from "@/server/services/trading";
import type { DayView } from "@/server/services/trading-days";
import { Clock } from "../../charts/Clock";
import { DayThreadChart } from "../../charts/Threads";
import { CoachSection } from "../../Coach";
import { clockEvents } from "../../News";
import { PlanSheet } from "../../PlanForm";
import { PlanListRow, TradeListRow } from "../../rows";
import { ShotStack } from "../../Screenshots";
import { SessionSheet } from "../../SessionSheet";
import { isPlanned, netOf, LeftOut, OverBadge, Pnl, sessionLine, TradeCount } from "../../shared";
import { TradeSheet } from "../../TradeForm";
import { WrapUpCard } from "../../WrapUp";

type Props = { today: string; now: number; mode: TradingMode; day: DayView; lists: TradingLists; news: News; newsFilter: NewsFilter };

/** One trading day, today or past, with or without trades: by the clock on one side, as a thread on the other. Everything on it can be added and edited. */
export function DayDetail({ today, now, mode, day, lists, news, newsFilter }: Props) {
  const router = useRouter();
  const [logging, setLogging] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [editing, setEditing] = useState(false);
  const { side, session, plans, trades, date, review } = day;
  /** Its trades come from the wallet: nothing is logged or planned by hand. */
  const onChain = side === "solana";
  const isToday = date === today;
  const arrow = { "aria-hidden": true, strokeWidth: 1.8, className: "size-5" } as const;
  const none = (words: string) => <p className="glass rounded-panel p-5 text-sm text-ink-2">{words}</p>;
  const { sums, r, paper } = netOf(trades);
  // Practice on past charts isn't part of the day.
  const real = trades.filter((trade) => trade.kind !== "backtest");
  const untimed = real.filter((trade) => trade.entryAt === null).length;
  const nothing = session.trades === 0 && plans.length === 0 && !isPlanned(session);

  return (
    <div className="flex flex-col gap-5.5 desk:gap-6">
      <PageHeader
        title={isToday ? "Today" : `${weekdayName(date)} ${Number(date.slice(8))}`}
        back={{ href: journalPath(side), label: SIDE_LABELS[side] }}
        subtitle={isToday ? longDate(date) : `${monthName(date.slice(0, 7), date)} ${date.slice(0, 4)}`}
        actions={
          <>
            <IconButton label="Day before" href={dayPath(side, addDays(date, -1))} icon={<ChevronLeft {...arrow} />} />
            {date < today && <IconButton label="Day after" href={dayPath(side, addDays(date, 1))} icon={<ChevronRight {...arrow} />} />}
          </>
        }
      />

      <section aria-label="Result" className={`glass side-wash overflow-hidden rounded-hero desk:grid desk:grid-cols-[minmax(300px,1fr)_minmax(0,2fr)] desk:grid-rows-[auto_1fr] ${paper ? "border-[1.5px]! border-dashed! border-ink-3!" : ""}`}>
        <div className="flex flex-col gap-3.5 p-5 pb-3.5 desk:p-6 desk:pb-3.5">
          <div className="flex min-h-6 items-center justify-between gap-3">
            <h2 className="eyebrow">Result</h2>
            <Button variant="ghost" size="small" onClick={() => setEditing(true)} className="-my-3 -mr-3">{isPlanned(session) ? "Edit session" : "Plan the session"}</Button>
          </div>
          <div>
            {sums.length === 0 ? (
              <p className="text-[1.75rem] font-semibold leading-9 tracking-[-0.02em]">{real.length > 0 ? "No result yet" : "No trades"}</p>
            ) : onChain ? (
              <p className={`mono whitespace-nowrap text-[3.25rem] font-medium leading-none tracking-[-0.04em] ${sums[0].minor < 0 ? "text-danger" : sums[0].minor > 0 ? "text-ok-text" : "text-ink-2"}`}>{solFigure(sums[0].minor)}<span className="ml-2 text-[1.375rem] tracking-normal text-ink-2">SOL</span></p>
            ) : (
              <Pnl {...sums[0]} className={`block leading-none tracking-[-0.04em] ${formatPnl(sums[0].minor, sums[0].currency).length > 8 ? "text-[2.75rem]" : "text-[3.75rem]"} desk:text-[3.25rem]`} />
            )}
            <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-2">
              <span>
                {sums.slice(1).map((sum) => <span key={sum.currency}><Pnl {...sum} /> · </span>)}
                {r !== null && <><span className="mono">{shortR(r)}</span> · </>}
                <TradeCount {...session} />{paper && " · paper"}
              </span>
              <OverBadge {...session} />
            </p>
          </div>
        </div>
        <div className="flex flex-col justify-end desk:col-start-2 desk:row-span-2 desk:row-start-1">
          {onChain ? <div className="px-5 desk:p-6"><DayThreadChart trades={[...trades].reverse()} maxTrades={session.maxTrades} past={!isToday} /></div> : real.length > 0 && <Clock trades={real} news={clockEvents(news, newsFilter)} maxTrades={session.maxTrades} now={isToday ? now : null} />}
        </div>
        <div className="flex flex-col gap-3.5 p-5 pt-3.5 empty:hidden desk:p-6 desk:pt-0">
          {!onChain && untimed > 0 && <LeftOut><span className="mono">{untimed}</span> without a time, not on the clock</LeftOut>}
          {(session.plan || sessionLine(session) || session.screenshots.length > 0) && (
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                {session.plan && <p className="text-[0.9375rem] whitespace-pre-line wrap-anywhere">{session.plan}</p>}
                {sessionLine(session) && <p className="text-small text-ink-2 first-letter:uppercase">{sessionLine(session)}</p>}
              </div>
              <ShotStack shots={session.screenshots} />
            </div>
          )}
        </div>
      </section>

      <div className="flex flex-col gap-5.5 desk:grid desk:grid-cols-2 desk:items-start desk:gap-6">
        <div id="review" className="min-w-0 scroll-mt-20 max-desk:order-4 desk:col-span-2">
          <CoachSection
            across
            today={today}
            job={review && { type: "review_day", targetId: review.id }}
            review={review ?? { coach: null, reviewQueued: false, reviewQueuedAt: null, reviewStopped: null }}
            ask={{ run: () => requestDayReview(date, side), off: nothing }}
            waiting={nothing ? "Queued once you wrap the day up." : "It’s queued when you wrap up, or ask now."}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-5.5 max-desk:contents desk:gap-6">
          <Section label="Trades" node="filled" className="max-desk:order-1" aside={onChain ? <span className="mono on-field">{trades.length}</span> : <Button variant="ghost" size="small" onClick={() => setLogging(true)} className="on-field -my-3 -mr-3">Log a trade</Button>}>
            {trades.length === 0 ? none("No trades.") : <ListGroup label="Trades">{trades.map((trade) => <TradeListRow key={trade.id} trade={trade} />)}</ListGroup>}
          </Section>
          {!onChain && (
            <Section label="Planned trades" title="Planned" className="max-desk:order-2" aside={<Button variant="ghost" size="small" onClick={() => setPlanning(true)} className="on-field -my-3 -mr-3">Add plan</Button>}>
              {plans.length === 0 ? none("Nothing was planned.") : <ListGroup label="Planned trades">{plans.map((plan) => <PlanListRow key={plan.id} plan={plan} />)}</ListGroup>}
            </Section>
          )}
        </div>
        <div className="min-w-0 max-desk:order-3"><WrapUpCard day={day} isToday={isToday} /></div>
      </div>

      <SessionSheet open={editing} onClose={() => setEditing(false)} session={session} />
      {!onChain && <TradeSheet open={logging} onClose={() => setLogging(false)} lists={lists} kind={mode} day={day.date} onCreated={(id) => router.push(`/track/trading/${id}`)} />}
      {!onChain && <PlanSheet open={planning} onClose={() => setPlanning(false)} lists={lists} day={day.date} today={today} kind={mode} />}
    </div>
  );
}
