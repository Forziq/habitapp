"use client";

import { CircleAlert, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { instantParts } from "@/lib/dates";
import { shortMoney } from "@/lib/prop-firm";
import type { Direction } from "@/lib/trading";
import { checkTrade } from "@/server/actions/trading";
import type { TradeCheck } from "@/server/services/practice";

type Props = { accountId: number | null; instrument: string; direction: Direction | null; entryPrice: string | null; stopPrice: string | null; size: string | null };

/** After typing stops for this long, the account is asked. */
const PAUSE_MS = 350;

/** What a full stop would do to the practice account the trade goes to. It warns and never holds back saving. */
export function StopLine({ accountId, instrument, direction, entryPrice, stopPrice, size }: Props) {
  const [check, setCheck] = useState<TradeCheck | null>(null);
  useEffect(() => {
    let gone = false;
    const timer = setTimeout(async () => {
      if (accountId === null) return setCheck(null);
      // Offline there's nothing to warn about: the form works on.
      const result = await checkTrade({ accountId, instrument, direction, entryPrice, stopPrice, size }).catch(() => null);
      if (!gone) setCheck(result?.ok ? result.data : null);
    }, accountId === null ? 0 : PAUSE_MS);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [accountId, instrument, direction, entryPrice, stopPrice, size]);
  return <div aria-live="polite" className="empty:hidden">{check && <Lines check={check} />}</div>;
}

function Lines({ check: { currency, stop, pausedUntil, mostSize, mostRisk, news } }: { check: TradeCheck }) {
  const money = (minor: number) => <span className="mono">{shortMoney(minor, currency)}</span>;
  const effect = stop && (stop.effect.does === "ends" ? "ends the account" : stop.effect.does === "pauses" ? "pauses you until tomorrow" : <>leaves {money(stop.effect.left)} today</>);
  const warnings = [
    pausedUntil && <>Paused until <span className="mono">{instantParts(pausedUntil).time}</span>: this trade won’t count</>,
    mostSize !== null && <>Too big: at most <span className="mono">{mostSize}</span></>,
    mostRisk !== null && <>Too much risk: at most {money(mostRisk)}</>,
    news && <>Too close to {news.title}, <span className="mono">{news.time}</span></>,
  ].filter(Boolean);
  if (!stop && warnings.length === 0) return null;
  const bad = stop !== null && stop.effect.does !== "leaves";
  return (
    <div className={`flex flex-col gap-1.5 rounded-field px-4 py-3 text-sm ${bad || warnings.length > 0 ? "bg-warn-soft" : "row"}`}>
      {stop && <Line alert={bad}>A full stop loses {money(stop.risk)} and {effect}</Line>}
      {warnings.map((warning, i) => <Line key={i} alert>{warning}</Line>)}
    </div>
  );
}

function Line({ alert, children }: { alert: boolean; children: React.ReactNode }) {
  const Icon = alert ? CircleAlert : ShieldCheck;
  return <p className="flex items-start gap-2"><Icon aria-hidden strokeWidth={1.8} className={`mt-px size-4.5 shrink-0 ${alert ? "text-warn" : "text-ink-3"}`} /><span>{children}</span></p>;
}
