"use client";

import { useState } from "react";
import { Chip } from "@/components/Chip";
import { formatR, SOL_CURRENCY, type StatGroup } from "@/lib/trading";
import { Pnl } from "./shared";

/** One bar per group from a zero line in the middle: gains to the right, losses to the left, always with the amount. */
export function GroupBars({ rows, currency }: { rows: StatGroup[]; currency: string }) {
  const most = Math.max(1, ...rows.map((row) => Math.abs(row.net)));
  return (
    <ul className="flex flex-col divide-y divide-line">
      {rows.map((row) => {
        const width = `${(Math.abs(row.net) / most) * 50}%`;
        return (
          <li key={row.key} className={`grid min-h-15 grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto] items-center gap-3 py-2.5 ${row.enough ? "" : "text-ink-2"}`}>
            <span className="min-w-0">
              <span className="block text-sm font-medium wrap-anywhere">{row.label}</span>
              <span className="block text-xs leading-5 text-ink-2">
                {row.trades} {row.trades === 1 ? "trade" : "trades"}
                {row.winRate !== null && ` · ${Math.round(row.winRate * 100)}% won`}
                {!row.enough && " · too few"}
              </span>
            </span>
            <span aria-hidden className="relative h-5">
              <span className="absolute inset-y-0 left-1/2 w-px bg-ink-3/40" />
              <span className={`absolute inset-y-1 ${row.net < 0 ? "right-1/2 origin-right rounded-l-[4px] bg-danger" : "left-1/2 origin-left rounded-r-[4px] bg-ok"} bar-x ${row.enough ? "" : "opacity-45"}`} style={{ width }} />
            </span>
            {/* As wide as its longest amount, so the zero lines of all rows meet. */}
            <span className={`${currency === SOL_CURRENCY ? "min-w-25" : "min-w-20"} text-right text-sm`}>
              <Pnl minor={row.net} currency={currency} />
              {row.avgR !== null && <span className="mono block text-xs leading-5 text-ink-2">{formatR(row.avgR)}</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** One chart with several ways to group it. */
export function Groups({ groups, currency }: { groups: { name: string; rows: StatGroup[] }[]; currency: string }) {
  const [shown, setShown] = useState(groups[0].name);
  return (
    <div className="flex flex-col gap-2">
      <div role="group" aria-label="Group by" className="flex flex-wrap gap-2">
        {groups.map(({ name }) => <Chip key={name} selected={name === shown} onClick={() => setShown(name)}>{name}</Chip>)}
      </div>
      <GroupBars rows={groups.find(({ name }) => name === shown)!.rows} currency={currency} />
    </div>
  );
}
