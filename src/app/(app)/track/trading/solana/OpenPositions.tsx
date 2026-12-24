"use client";

import { useState } from "react";
import { ListRow } from "@/components/ListGroup";
import { Section } from "@/components/Section";
import { timeAgo } from "@/lib/dates";
import { formatSol } from "@/lib/trading";
import type { OpenPosition } from "@/server/services/solana-positions";
import { StillInDial } from "../charts/marks";

const ON_DESK = 6;
/** On the phone two are enough to see that there are some; with many, five say more. */
const onPhone = (count: number) => (count <= 3 ? count : count > 8 ? 5 : 2);

/** Trades that still hold tokens, with what those cost. No price is asked for, so there is no result yet. */
export function OpenPositions({ positions, now }: { positions: OpenPosition[]; now: number }) {
  const [all, setAll] = useState(false);
  if (positions.length === 0) return null;
  const count = positions.length;
  const more = (label: string, className: string) => (
    <li className={`border-t border-line ${className}`}>
      <button type="button" onClick={() => setAll(!all)} className="min-h-13 w-full px-(--row-x) text-left text-[0.9375rem] font-medium text-accent -outline-offset-2 hover:bg-row">{label}</button>
    </li>
  );
  return (
    <Section label="Still open" node="filled" aside={<span className="mono on-field">{count}</span>} className="h-full">
      <ul aria-label="Still open" className="glass flex-1 overflow-hidden rounded-panel py-1">
        {positions.map(({ tradeId, name, openedAt, solIn, basisRemaining }, i) => {
          const hidden = all ? "" : i >= ON_DESK ? "hidden" : i >= onPhone(count) ? "max-desk:hidden" : "";
          return (
            <ListRow
              key={tradeId}
              className={hidden}
              href={`/track/trading/${tradeId}`}
              chevron={false}
              leading={<StillInDial part={Number(solIn) > 0 ? Number(basisRemaining) / Number(solIn) : 0} />}
              title={name}
              subtitle={`Bought ${timeAgo(openedAt, now)}`}
              after={
                <span className="mono shrink-0 text-right">
                  <span className="block font-medium">{formatSol(Number(basisRemaining)).replace(" SOL", " in")}</span>
                  <span className="block text-xs leading-5 text-ink-2">of {formatSol(Number(solIn))}</span>
                </span>
              }
            />
          );
        })}
        {all ? (count > ON_DESK || count > onPhone(count)) && more("Show fewer", count > ON_DESK ? "" : "desk:hidden") : (
          <>
            {count > onPhone(count) && more(`Show all ${count}`, "desk:hidden")}
            {count > ON_DESK && more(`Show all ${count}`, "max-desk:hidden")}
          </>
        )}
      </ul>
    </Section>
  );
}
