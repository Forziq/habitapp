"use client";

import { ArrowUpRight } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/Button";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Section } from "@/components/Section";
import { timeAgo } from "@/lib/dates";
import { formatSol } from "@/lib/trading";
import type { OpenPosition } from "@/server/services/solana-positions";

const SHOWN = 4;

/** Trades that still hold tokens, with what those cost. No price is asked for, so there is no result yet. */
export function OpenPositions({ positions, now }: { positions: OpenPosition[]; now: number }) {
  const [all, setAll] = useState(false);
  if (positions.length === 0) return null;
  const listed = all ? positions : positions.slice(0, SHOWN);
  return (
    <Section label="Still open" aside={<span className="mono">{positions.length}</span>}>
      <ListGroup label="Still open">
        {listed.map(({ tradeId, name, openedAt, solIn, basisRemaining }) => (
          <ListRow
            key={tradeId}
            href={`/track/trading/${tradeId}`}
            chevron={false}
            leading={<span className="row grid size-10 place-items-center rounded-field text-ink-2"><ArrowUpRight aria-hidden strokeWidth={1.8} className="size-4.5" /></span>}
            title={name}
            subtitle={`Bought ${timeAgo(openedAt, now)}`}
            after={
              <span className="mono shrink-0 text-right">
                <span className="block font-medium">{formatSol(Number(basisRemaining))}</span>
                <span className="block text-xs leading-5 text-ink-2">of {formatSol(Number(solIn))} in</span>
              </span>
            }
          />
        ))}
      </ListGroup>
      {positions.length > SHOWN && <Button variant="ghost" size="small" onClick={() => setAll(!all)} className="self-start">{all ? "Show fewer" : `Show all ${positions.length}`}</Button>}
    </Section>
  );
}
