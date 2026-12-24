import type { ReactNode } from "react";
import { dayMonth, shortDate } from "@/lib/dates";
import { currencySymbol } from "@/lib/money";
import { shortMoney, type PropDay } from "@/lib/prop-firm";
import { ladder, stepPair, type LadderRung } from "@/lib/trade-charts";
import { formatPnl } from "@/lib/trading";
import type { StageStatus } from "@/lib/prop-engine";
import { AxisText } from "./marks";

/** What the charts of an account need, real or practice. */
export type Charted = { currency: string; /** The balance it started with, and the floor then. */ start: number; firstFloor: number; status: Pick<StageStatus, "balance" | "today" | "daily" | "drawdown" | "target" | "profit"> };

/** How much is left as a level bar down to its limit, which is the dashed line it stands on. mark: a level to stay under. */
export function LevelBar({ part, mark, label }: { /** 0 to 1. */ part: number; mark?: number; label: string }) {
  const filled = Math.min(1, Math.max(0, part)) * 100;
  return (
    <span role="img" aria-label={label} className="relative block h-3.5 border-b-[1.5px] border-dashed border-ink-3">
      <span className="absolute bottom-0 left-0 h-[9px] rounded-tr-[2px]" style={{ width: `${filled}%`, background: "color-mix(in srgb, var(--side) 34%, transparent)" }} />
      <span className="absolute bottom-0 h-3.5 w-[2.5px] bg-ink" style={{ left: `calc(${filled}% - ${(filled / 100) * 2.5}px)` }} />
      {mark !== undefined && <span className="absolute -bottom-[5px] h-6 border-l-2 border-dashed border-warn" style={{ left: `${mark * 100}%` }} />}
    </span>
  );
}

/** Where the balance stands between the target above it and the limits under it. */
export function Ladder({ account: { status, start, currency } }: { account: Charted }) {
  const { balance, today, daily, drawdown, target } = status;
  const rungs: LadderRung[] = [
    ...(target ? [{ name: "Target" as const, value: start + target.goal }] : []),
    { name: "Now", value: balance },
    ...(daily ? [{ name: "Daily limit" as const, value: balance - today - daily.limit }] : []),
    { name: "Drawdown floor", value: drawdown.floor },
  ];
  return (
    <>
      <Rungs rungs={rungs} currency={currency} width={362} height={216} className="desk:hidden" />
      <Rungs rungs={rungs} currency={currency} width={700} height={260} className="max-desk:hidden" />
    </>
  );
}

function Rungs({ rungs, currency, width, height, className }: { rungs: LadderRung[]; currency: string; width: number; height: number; className: string }) {
  const levels = ladder(rungs, height);
  const at = (name: LadderRung["name"]) => levels.find((level) => level.name === name)?.y;
  const now = at("Now")!;
  const target = at("Target");
  // The limit that comes first below the balance.
  const under = Math.min(...levels.filter((level) => level.name !== "Now" && level.name !== "Target").map((level) => level.y));
  const [left, size] = width > 500 ? [70, 140] : [36, 72];
  const money = (value: number) => shortMoney(Math.round(value / 100) * 100, currency);
  return (
    <svg role="img" aria-label={`Balance ${money(levels.find((level) => level.name === "Now")!.value)}. ${levels.filter((level) => level.name !== "Now").map((level) => `${level.name} ${money(level.value)}`).join(", ")}`} viewBox={`0 0 ${width} ${height}`} className={`block w-full ${className}`}>
      {under > now && <rect x={left} y={now} width={size} height={under - now} rx={3} style={{ fill: "color-mix(in srgb, var(--side) 34%, transparent)" }} />}
      {target !== undefined && target < now && <rect x={left} y={target} width={size} height={now - target} rx={3} fill="none" strokeWidth={1.2} strokeDasharray="4 3" className="stroke-ink-2" />}
      {levels.map((level) => (
        <g key={level.name}>
          <path d={`M0 ${level.y}H${width}`} strokeWidth={level.name === "Now" ? 2 : 1} strokeDasharray={level.name === "Now" || level.name === "Target" ? undefined : "6 4"} className={level.name === "Now" ? "stroke-accent" : level.name === "Target" ? "stroke-side" : "stroke-ink-2"} />
          <text x={width - 16} y={level.labelY} textAnchor="end" fontSize={13} paintOrder="stroke" stroke="var(--ground)" strokeOpacity={0.8} strokeWidth={4} fontWeight={level.name === "Now" ? 600 : 400} className={level.name === "Now" ? "fill-ink" : "fill-ink-2"}>
            {level.name} <tspan className="mono fill-ink" fontWeight={500}>{money(level.value)}</tspan>
          </text>
        </g>
      ))}
      <circle cx={left + size / 2} cy={now} r={5} strokeWidth={2} className="fill-ground stroke-accent" />
    </svg>
  );
}

/** The profit day by day, and the floor it must stay above. */
export function ProfitAndFloor({ account, days }: { account: Charted; days: PropDay[] }): ReactNode {
  return (
    <>
      <Steps account={account} days={days} width={362} height={210} className="desk:hidden" />
      <Steps account={account} days={days} width={520} height={300} className="max-desk:hidden" />
    </>
  );
}

function Steps({ account: { start, firstFloor, currency, status }, days, width, height, className }: { account: Charted; days: PropDay[]; width: number; height: number; className: string }) {
  const units = (minor: number) => (minor - start) / 100;
  const chart = stepPair({ upper: [0, ...days.map((day) => units(day.balance))], lower: [units(firstFloor), ...days.map((day) => units(day.floor))], width, height });
  const money = (value: number) => (Math.abs(value) >= 1000 ? `${value < 0 ? "−" : ""}${currencySymbol(currency)}${Math.abs(value) / 1000}k` : shortMoney(value * 100, currency));
  const step = (chart.end.x - chart.start) / days.length;
  return (
    <svg role="img" aria-label={`Profit over ${days.length} days, now ${shortMoney(status.profit, currency)}, with the floor ${shortMoney(status.drawdown.left, currency)} below`} viewBox={`0 0 ${width} ${height}`} className={`block w-full ${className}`}>
      <path d={chart.area} className="fill-side" opacity={0.1} />
      {chart.ticks.map(({ value, y }) => (
        <g key={value}>
          <path d={`M0 ${y}H${width}`} strokeOpacity={value === 0 ? 0.7 : 0.3} className="stroke-side" />
          <AxisText x={width - 14} y={y - 5}>{money(value)}</AxisText>
        </g>
      ))}
      <path d={chart.lower} fill="none" strokeWidth={1.8} strokeDasharray="6 4" className="stroke-ink-2" />
      <path d={chart.upper} pathLength={1} fill="none" strokeWidth={2} className="line-draw stroke-ink" />
      <rect x={chart.end.x - 4.5} y={chart.end.y - 4.5} width={9} height={9} rx={2} className="fill-ink" />
      <text x={chart.names.x} y={chart.names.upper} textAnchor="middle" fontSize={12.5} className="fill-ink-2">profit</text>
      <text x={chart.names.x} y={chart.names.lower} textAnchor="middle" fontSize={12.5} className="fill-ink-2">floor</text>
      {days.map((day, i) => <rect key={day.day} x={chart.start + step * i} y={0} width={step} height={height - 26} fill="transparent"><title>{`${shortDate(day.day)}: ${formatPnl(day.net, currency)}`}</title></rect>)}
      <AxisText x={chart.start} y={height - 6} anchor="start">{dayMonth(days[0].day)}</AxisText>
      <AxisText x={chart.end.x} y={height - 6}>{dayMonth(days[days.length - 1].day)}</AxisText>
    </svg>
  );
}
