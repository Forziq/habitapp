"use client";

import Link from "next/link";
import { useState } from "react";
import { Card, SectionLabel } from "@/components/Card";
import { KIND_LABELS, MOOD_LABELS, formatPnl, parseMoney } from "@/lib/trading";
import type { TradingToday } from "@/server/services/trading";
import { SessionSheet } from "./track/trading/SessionSheet";

/** Today's trading at a glance: is the plan done, how many trades. Shown once the journal is in use. */
export function TradingStrip({ trading, index }: { trading: TradingToday; index: number }) {
  const [planning, setPlanning] = useState(false);
  const { session, planDone, net } = trading;
  const count = session.maxTrades ? `${session.trades} of ${session.maxTrades} trades` : `${session.trades} ${session.trades === 1 ? "trade" : "trades"}`;
  return (
    <Card as="section" index={index} aria-label="Trading" className="space-y-1 p-4">
      <div className="flex items-center justify-between">
        <SectionLabel>Trading</SectionLabel>
        <Link href="/track/trading" className="text-small -my-3 flex min-h-11 min-w-11 items-center justify-center rounded-control px-1 font-semibold text-accent-text hover:underline">
          Journal
        </Link>
      </div>
      <button
        type="button"
        onClick={() => setPlanning(true)}
        className="-mx-2 flex min-h-11 w-[calc(100%+1rem)] items-center gap-3 rounded-control px-2 text-left transition-colors duration-fast hover:bg-raised"
      >
        <span className="min-w-0 flex-1">
          <span className="block">{planDone ? "Plan done" : "Plan not written"}{session.mood !== null && ` · mood ${MOOD_LABELS[session.mood].toLowerCase()}`}</span>
          <span className="text-small block text-ink-2">
            {[count, ...net.map((one) => `${formatPnl(parseMoney(one.net) ?? 0, one.currency)}${one.kind === "live" ? "" : ` ${KIND_LABELS[one.kind].toLowerCase()}`}`)].join(" · ")}
          </span>
        </span>
        <span className="text-small text-accent-text">{planDone ? "Edit" : "Plan"}</span>
      </button>
      <SessionSheet open={planning} onClose={() => setPlanning(false)} session={session} />
    </Card>
  );
}
