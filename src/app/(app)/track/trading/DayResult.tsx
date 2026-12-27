import type { ReactNode } from "react";
import { AfterWrapUp, MoneyToggle, useCalm } from "@/components/Calm";
import { shortDate } from "@/lib/dates";
import { nextMarketDay, type MarketClosed } from "@/lib/market-days";
import { shortR, tradeName } from "@/lib/trading";
import { dayRules, type RecentForm } from "@/lib/trading-calm";
import type { SessionView, TradeRow } from "@/server/services/trading";
import { Lead, netOf, OverBadge, Pnl, rulesLeft, RunLine, SizeLine, TradeCount, useLead } from "./shared";

type Props = { trades: TradeRow[]; session: SessionView; isToday: boolean; /** The market was shut, and why. */ closed?: MarketClosed | null; /** Without a result to show. */ none: string; /** After the number of trades. */ children?: ReactNode };

/** What a day came to: the rules, R or money first (Settings → Trading), and the rest on a line under it. */
export function DayResult({ trades, session, isToday, closed, none, children }: Props) {
  if (closed && trades.length === 0) return <ClosedDay closed={closed} opens={isToday ? nextMarketDay(session.date) : null} />;
  return <Result trades={trades} session={session} isToday={isToday} none={none}>{children}</Result>;
}

/** In place of a result, on a weekend or a US bank holiday. */
function ClosedDay({ closed, opens }: { closed: MarketClosed; opens: string | null }) {
  return (
    <div>
      <p className="text-[1.75rem] font-semibold leading-9 tracking-[-0.02em]">Market closed</p>
      <p className="mt-2 text-sm text-ink-2">{closed.name}, no trades{opens && <> · opens {shortDate(opens)}</>}</p>
    </div>
  );
}

function Result({ trades, session, isToday, none, children }: Omit<Props, "closed">) {
  const { hidden, locked } = useCalm();
  const net = netOf(trades);
  const { sums } = net;
  const r = locked ? null : net.r;
  const rules = dayRules(trades, session.maxTrades);
  const { kept, broken } = rules ?? { kept: 0, broken: 0 };
  const marked = kept + broken;
  const lead = useLead({ marked, r });
  const amounts = hidden ? [] : lead === "money" ? sums.slice(1) : sums;
  const left = lead === "money" ? null : rulesLeft(rules, { broken: lead === "rules" });
  return (
    <div>
      <Lead kept={kept} marked={marked} r={r} sum={sums[0]} none={<p className="text-[1.75rem] font-semibold leading-9 tracking-[-0.02em]">{lead !== null || trades.length === 0 || sums.length === 0 ? none : "Rules not checked yet"}</p>} />
      <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-2">
        <span>
          {amounts.map((sum) => <span key={sum.currency}><Pnl {...sum} /> · </span>)}
          {r !== null && lead !== "r" && <><span className="mono">{shortR(r)}</span> · </>}
          {trades.length === 0 && session.maxTrades && isToday ? <><span className="mono">{session.maxTrades}</span> at most today</> : trades.length === 0 ? "No maximum set" : <TradeCount {...session} />}
          {left && trades.length > (rules?.unchecked ?? 0) && ` · ${left}`}
          {children}
        </span>
        <OverBadge {...session} />
      </p>
      {sums.length > 0 && (locked ? <AfterWrapUp className="-mb-3" /> : <MoneyToggle className="-mb-3 -ml-3.5" />)}
    </div>
  );
}

/** What to know before the next trade: a losing run, and any of today's trades that was bigger than usual. */
export function Heads({ recent, trades }: { recent: RecentForm; trades: TradeRow[] }) {
  const big = trades.filter((trade) => recent.sizes[trade.id]);
  if (!recent.run && big.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      {big.map((trade) => <SizeLine key={trade.id} note={recent.sizes[trade.id]} name={tradeName(trade, "Trade")} />)}
      <RunLine run={recent.run} />
    </div>
  );
}
