"use client";

import { CircleAlert, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { useCalm } from "@/components/Calm";
import { instantParts } from "@/lib/dates";
import { shortMoney } from "@/lib/prop-firm";
import type { Direction, LOGGED_SOURCES, TradeKind } from "@/lib/trading";
import type { SizeNote } from "@/lib/trading-calm";
import { checkSize, checkTrade } from "@/server/actions/trading";
import type { TradeCheck } from "@/server/services/practice";
import { SizeLine } from "./shared";

type Props = { /** The practice account it goes to, if it is one. */ accountId: number | null; /** What a usual size is measured in and against. */ market: { source: (typeof LOGGED_SOURCES)[number]; kind: TradeKind; accountId: number | null }; instrument: string; direction: Direction | null; entryPrice: string | null; stopPrice: string | null; size: string | null };

/** After typing stops for this long, the account is asked. */
const PAUSE_MS = 350;

/** What a full stop would do to the practice account the trade goes to, and whether that is more than usual. It warns and never holds back saving. */
export function StopLine({ accountId, market: { source, kind, accountId: account }, instrument, direction, entryPrice, stopPrice, size }: Props) {
  const [check, setCheck] = useState<TradeCheck | null>(null);
  const [note, setNote] = useState<SizeNote | null>(null);
  const watchesSize = useCalm().calm.sizeDrift > 0;
  useEffect(() => {
    let gone = false;
    const timer = setTimeout(async () => {
      const trade = { instrument, direction, entryPrice, stopPrice, size };
      const whole = watchesSize && direction !== null && entryPrice !== null && stopPrice !== null && size !== null;
      // Offline there's nothing to warn about: the form works on.
      const [effect, bigger] = await Promise.all([
        accountId === null ? null : checkTrade({ ...trade, accountId }).catch(() => null),
        whole ? checkSize({ ...trade, source, kind, accountId: account }).catch(() => null) : null,
      ]);
      if (gone) return;
      setCheck(effect?.ok ? effect.data : null);
      setNote(bigger?.ok ? bigger.data : null);
    }, PAUSE_MS);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [accountId, account, source, kind, watchesSize, instrument, direction, entryPrice, stopPrice, size]);
  return <div aria-live="polite" className="flex flex-col gap-2 empty:hidden">{check && <Lines check={check} />}{note && <div className="rounded-field bg-warn-soft px-4 py-3"><SizeLine note={note} /></div>}</div>;
}

function Lines({ check: { currency, stop, pausedUntil, mostSize, mostRisk, mostRiskPercent, news } }: { check: TradeCheck }) {
  const { locked } = useCalm();
  const money = (minor: number) => <span className="mono">{shortMoney(minor, currency)}</span>;
  const effect = stop && (stop.effect.does === "ends" ? "ends the account" : stop.effect.does === "pauses" ? "pauses you until tomorrow" : locked ? (stop.losses === null ? "leaves room today" : <>leaves <span className="mono">{stop.losses}</span> full {stop.losses === 1 ? "loss" : "losses"}</>) : <>leaves {money(stop.effect.left)} today</>);
  const warnings = [
    pausedUntil && <>Paused until <span className="mono">{instantParts(pausedUntil).time}</span>: this trade won’t count</>,
    mostSize !== null && <>Too big: at most <span className="mono">{mostSize}</span></>,
    mostRisk !== null && <>Too much risk: at most {locked ? <><span className="mono">{mostRiskPercent}%</span> of the account</> : money(mostRisk)}</>,
    news && <>Too close to {news.title}, <span className="mono">{news.time}</span></>,
  ].filter(Boolean);
  if (!stop && warnings.length === 0) return null;
  const bad = stop !== null && stop.effect.does !== "leaves";
  return (
    <div className={`flex flex-col gap-1.5 rounded-field px-4 py-3 text-sm ${bad || warnings.length > 0 ? "bg-warn-soft" : "row"}`}>
      {stop && <Line alert={bad}>{locked ? <>A full stop {effect}</> : <>A full stop loses {money(stop.risk)} and {effect}</>}</Line>}
      {warnings.map((warning, i) => <Line key={i} alert>{warning}</Line>)}
    </div>
  );
}

function Line({ alert, children }: { alert: boolean; children: React.ReactNode }) {
  const Icon = alert ? CircleAlert : ShieldCheck;
  return <p className="flex items-start gap-2"><Icon aria-hidden strokeWidth={1.8} className={`mt-px size-4.5 shrink-0 ${alert ? "text-warn" : "text-ink-3"}`} /><span>{children}</span></p>;
}
