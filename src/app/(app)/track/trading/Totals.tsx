"use client";

import { ChevronsUpDown } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/Button";
import { useCalm } from "@/components/Calm";
import { Ring } from "@/components/Ring";
import { Section } from "@/components/Section";
import { formatPnl, shortR, SOL_CURRENCY, solFigure } from "@/lib/trading";
import type { FormSpan, RecentForm } from "@/lib/trading-calm";
import type { DayView } from "@/server/services/trading-days";
import { isPlanned, percent, Rates } from "./shared";

/** Whether the period's totals are folded away now. Opened, they stay open while he is on the page. */
export function useFold(today: DayView): { folded: boolean; open: () => void } {
  const { foldTotals } = useCalm().calm;
  const [opened, setOpened] = useState(false);
  const trading = (isPlanned(today.session) || today.session.trades > 0) && today.wrapUp === null;
  return { folded: !opened && (foldTotals === "always" || (foldTotals === "session" && trading)), open: () => setOpened(true) };
}

/** In place of the totals. */
export function FoldedTotals({ period, onOpen }: { period: string; onOpen: () => void }) {
  const { foldTotals } = useCalm().calm;
  return (
    <section aria-label="Totals" className="flex items-center justify-between gap-3 border-t border-line px-5 py-3 desk:px-6">
      <div className="min-w-0">
        <h2 className="text-[0.9375rem] font-medium">Totals, {period}</h2>
        <p className="text-small text-ink-2">{foldTotals === "session" ? "Folded until you wrap up the day" : "Folded away"}</p>
      </div>
      <Button variant="ghost" size="small" onClick={onOpen} className="-mr-3"><ChevronsUpDown aria-hidden strokeWidth={1.8} className="size-4.5" />Show totals</Button>
    </section>
  );
}

const share = ({ kept, marked }: FormSpan["rules"]) => (marked === 0 ? "–" : percent(kept / marked));

/** The last trades against as many before them, whatever the period: one day against another says nothing. */
export function LastTrades({ compare, currency }: { compare: RecentForm["compare"]; currency: string }): ReactNode {
  const { hidden, locked } = useCalm();
  if (locked || !compare || compare.trades === 0) return null;
  const { size, trades, last, before } = compare;
  const money = (minor: number) => (currency === SOL_CURRENCY ? solFigure(minor) : formatPnl(minor, currency));
  const inR = last?.avgR != null && before?.avgR != null;
  const average = (one: FormSpan) => (inR ? shortR(one.avgR!) : money(one.average));
  return (
    <Section label={`Your last ${size} trades`} aside={last && <span className="on-field">against the {size} before</span>}>
      <div className="glass rounded-panel p-5 desk:p-6">
        {last && before ? (
          <div className="[&>dl]:border-t-0 [&>dl]:pt-0">
            <Rates
              rates={[
                { label: "Rules kept", note: `was ${share(before.rules)}`, figure: share(last.rules) },
                ...(inR || !hidden ? [{ label: "Average", note: `was ${average(before)}`, figure: average(last) }] : []),
                { label: "Won", note: `was ${percent(before.winRate)}`, figure: percent(last.winRate) },
              ]}
            />
          </div>
        ) : (
          <div className="flex items-center gap-4">
            <Ring node part={trades / (size * 2)} label={`${trades} of ${size * 2} trades`} className="size-16"><span className="mono text-[0.8125rem] font-medium">{trades}/{size * 2}</span></Ring>
            <p className="text-small text-ink-2">The comparison starts at <span className="mono">{size * 2}</span> trades</p>
          </div>
        )}
      </div>
    </Section>
  );
}
