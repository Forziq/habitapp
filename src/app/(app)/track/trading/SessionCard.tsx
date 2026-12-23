"use client";

import { useState, type ReactNode } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { BIAS_LABELS, formatR, type TradingMode } from "@/lib/trading";
import type { SessionView } from "@/server/services/trading";
import type { DayView } from "@/server/services/trading-days";
import { ShotGrid } from "./Screenshots";
import { SessionSheet } from "./SessionSheet";
import { Fact, NetFigure, Pnl, netOf } from "./shared";

/** "Long · mood 4 of 5" */
export function sessionLine(session: SessionView): string {
  return [session.bias && BIAS_LABELS[session.bias], session.mood && `mood ${session.mood} of 5`].filter(Boolean).join(" · ") || "Session";
}

const tradeCount = ({ trades, maxTrades }: SessionView) => (maxTrades ? `${trades} of ${maxTrades} trades` : `${trades} ${trades === 1 ? "trade" : "trades"}`);

/** What the day came to, big, with its R and the trades won. */
export function DayNet({ trades, small, children }: { trades: DayView["trades"]; /** Where another figure is the page's big one. */ small?: boolean; children?: ReactNode }) {
  const { sums, r, won, paper } = netOf(trades);
  if (sums.length === 0) return null;
  const [main, ...others] = sums;
  return (
    <div>
      {small ? <Pnl {...main} className="block text-[1.5rem] leading-tight tracking-[-0.02em]" /> : <NetFigure {...main} />}
      <p className="mt-1 text-sm text-ink-2">
        {others.map((sum) => <span key={sum.currency}><Pnl {...sum} /> · </span>)}
        {paper ? "paper" : "net after fees"}
        {r !== null && <> · <span className="mono">{formatR(r)}</span></>}
        {children ?? <> · {won} won</>}
      </p>
    </div>
  );
}

/** Something was saved before trading: words, a mood, a bias or a chart. */
export const isPlanned = ({ plan, mood, bias, screenshots }: SessionView) => plan !== null || mood !== null || bias !== null || screenshots.length > 0;

/** Mood, bias and how many trades are left, with the plan's own words and charts. */
export function SessionFacts({ session }: { session: SessionView }) {
  return (
    <>
      <dl className="grid grid-cols-3 gap-3">
        <Fact label="Mood">{session.mood ? <span className="mono">{session.mood} of 5</span> : <span className="text-ink-2">–</span>}</Fact>
        {session.side !== "solana" && <Fact label="Bias">{session.bias ? BIAS_LABELS[session.bias] : <span className="text-ink-2">–</span>}</Fact>}
        <Fact label="Trades"><span className="mono">{session.maxTrades ? `${session.trades} of ${session.maxTrades}` : session.trades}</span></Fact>
      </dl>
      {session.plan && <p className="whitespace-pre-line text-ink-2 wrap-anywhere">{session.plan}</p>}
      <ShotGrid shots={session.screenshots} />
    </>
  );
}

/** Today's session: the result so far big, then the plan it goes by. children: the buttons that log and plan. */
export function SessionCard({ day, mode, children }: { day: DayView; /** Futures and forex only: the wallet has no paper money. */ mode?: TradingMode; children?: ReactNode }) {
  const [planning, setPlanning] = useState(false);
  const { session } = day;
  const written = isPlanned(session);
  return (
    <Card as="section" hero aria-label="Today's session" className={`flex flex-col gap-4 p-5 desk:p-7 ${mode === "paper" ? "border-dashed! border-ink-3/60!" : ""}`}>
      <div className="-my-2.5 flex items-center justify-between gap-3">
        <h2 className="eyebrow flex flex-wrap items-center gap-x-3 gap-y-1">Today’s session{mode && <Badge tone={mode === "paper" ? "dashed" : "neutral"} className="tracking-normal normal-case">{mode === "paper" ? "Paper money" : "Real money"}</Badge>}</h2>
        <Button variant="ghost" size="small" onClick={() => setPlanning(true)} className="-mr-3">{written ? "Edit session" : "Plan the session"}</Button>
      </div>
      {netOf(day.trades).sums.length > 0 ? <DayNet trades={day.trades} small={day.side === "solana"}> · {tradeCount(session)}</DayNet> : !written && <p className="text-title">{session.trades > 0 ? tradeCount(session) : "No plan written yet"}</p>}
      {written && <SessionFacts session={session} />}
      {children && <div className="flex flex-wrap gap-3">{children}</div>}
      <SessionSheet open={planning} onClose={() => setPlanning(false)} session={session} />
    </Card>
  );
}
