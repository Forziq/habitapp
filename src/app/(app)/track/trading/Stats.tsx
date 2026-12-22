"use client";

import { ChartNoAxesColumn, ChevronDown } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Card } from "@/components/Card";
import { Chip } from "@/components/Chip";
import { EmptyState } from "@/components/EmptyState";
import { LineChart } from "@/components/LineChart";
import { Ring } from "@/components/Ring";
import { StatTile } from "@/components/StatTile";
import { dayMonth, instantParts } from "@/lib/dates";
import { formatPips } from "@/lib/forex";
import { formatPnl, formatR, formatSol, MIN_GROUP, minorPerUnit, toMinor, type CurvePoint, type TradingStats } from "@/lib/trading";
import { rememberStats } from "@/server/actions/trading";
import type { StatsRange } from "@/server/queries";
import type { StatsResult } from "@/server/services/trading";
import { GroupBars, Groups } from "./Groups";
import { RBars } from "./RBars";
import { Pnl } from "./shared";

/** Under this many trades a rate says more about luck than about trading. */
const ENOUGH = 10;

const percent = (rate: number | null) => (rate === null ? "–" : `${Math.round(rate * 100)}%`);

type Props = {
  data: StatsResult;
  /** As it was left on this device. */
  startsOpen: boolean;
  range: StatsRange;
  /** What can be picked, and what each is called. One: nothing to pick. */
  ranges: { value: StatsRange; label: string }[];
  onRange: (range: StatsRange) => void;
  /** "paper", "live" or "backtest" */
  word: string;
};

/** The numbers behind the trades, on the same page as the trades. Folded away with one press, and it stays that way. */
export function Stats({ data, startsOpen, range, ranges, onRange, word }: Props) {
  const [open, setOpen] = useState(startsOpen);
  const { currency, stats, needDetails } = data;
  const { overall } = stats;
  function toggle() {
    setOpen(!open);
    // Nothing to say if it isn't saved: it opens as before next time.
    rememberStats(!open).catch(() => {});
  }
  const some = currency !== null && overall.trades > 0;
  return (
    <section aria-label="Stats" className="flex flex-col gap-4">
      <h2>
        <button type="button" aria-expanded={open} aria-controls="trading-stats" onClick={toggle} className="glass flex min-h-14 w-full items-center gap-3 rounded-panel px-5 text-left">
          <span className="text-title">Stats</span>
          <span className="text-small min-w-0 flex-1 text-right font-normal text-ink-2">
            {some ? <><Pnl minor={overall.net} currency={currency} /> · <span className="mono">{overall.trades}</span> {overall.trades === 1 ? "trade" : "trades"}</> : "Nothing to count yet"}
          </span>
          <ChevronDown aria-hidden strokeWidth={1.8} className={`size-5 shrink-0 text-accent transition-[rotate] duration-base ${open ? "rotate-180" : ""}`} />
        </button>
      </h2>
      {open && (
        <div id="trading-stats" className="flex flex-col gap-4">
          {ranges.length > 1 && (
            <div role="group" aria-label="Stats for" className="flex flex-wrap gap-2">
              {ranges.map(({ value, label }) => <Chip key={value} selected={value === range} onClick={() => onRange(value)}>{label}</Chip>)}
            </div>
          )}
          {some ? (
            <Figures data={data} currency={currency} label={ranges.find((one) => one.value === range)?.label ?? "all"} />
          ) : (
            <Card className="p-5">
              <EmptyState
                icon={ChartNoAxesColumn}
                title="Nothing to count yet"
                message={[stats.open > 0 && `Without a P&L: ${stats.open}.`, needDetails > 0 && `Needing details: ${needDetails}.`].filter(Boolean).join(" ") || `The first ${word} trade with a P&L starts the charts.`}
                className="py-4"
              />
            </Card>
          )}
        </div>
      )}
    </section>
  );
}

function Figures({ data, currency, label }: { data: StatsResult; currency: string; label: string }) {
  const { stats, solana, needDetails } = data;
  const { overall, curve } = stats;
  const thin = overall.trades < ENOUGH;
  const rates: { label: string; note: string; figure: ReactNode }[] = [
    { label: "Win rate", note: `${overall.wins} of ${overall.trades}`, figure: percent(overall.winRate) },
    { label: "Average", note: "a trade", figure: overall.avgR === null ? "–" : formatR(overall.avgR) },
    { label: "Expect", note: "a trade", figure: overall.expectancy === null ? "–" : formatPnl(Math.round(overall.expectancy), currency) },
  ];
  const groups = [
    { name: "Setup", rows: stats.bySetup },
    { name: "Weekday", rows: stats.byWeekday },
    { name: "Hour", rows: stats.byHour },
    { name: "Felt", rows: stats.byEmotion },
    { name: "Mood", rows: stats.byMood },
    ...(solana ? [{ name: "Held", rows: solana.byHold }, { name: "Token’s age", rows: solana.byAge }, { name: "Bought on", rows: solana.byVenue }] : []),
  ];
  return (
    <>
      <Card as="section" aria-label="Net P&L" className="flex flex-col gap-4 p-5 desk:grid desk:grid-cols-[minmax(0,1fr)_minmax(0,2.2fr)] desk:gap-10 desk:p-7">
        <div className="flex flex-col">
          <h3 className="eyebrow text-ink-2!">Net, {label}</h3>
          <Pnl minor={overall.net} currency={currency} className="text-[2rem] leading-tight tracking-[-0.03em]" />
          {overall.pips !== null && <p className="mono text-sm text-ink-2">{formatPips(overall.pips)} in forex</p>}
          {solana?.eurNet && <p className="mono text-sm text-ink-2">{formatPnl(toMinor(solana.eurNet), "EUR")}</p>}
          {thin ? (
            <div className="mt-4 flex items-center gap-4">
              <Ring node part={overall.trades / ENOUGH} label={`${overall.trades} of ${ENOUGH} trades`} className="size-20">
                <span className="mono font-medium">{overall.trades}/{ENOUGH}</span>
              </Ring>
              <div>
                <h4 className="font-semibold">Not enough trades yet</h4>
                <p className="text-small text-ink-2">Rates start at {ENOUGH}.</p>
              </div>
            </div>
          ) : (
            <dl className="mt-auto divide-y divide-line border-t border-line max-desk:hidden">
              {rates.map((rate) => (
                <div key={rate.label} className="flex items-baseline justify-between gap-3 py-3">
                  <dt className="text-small text-ink-2">{rate.label}, {rate.note}</dt>
                  <dd className="mono text-lg font-medium">{rate.figure}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        {curve.length > 1 && <NetCurve curve={curve} currency={currency} />}
      </Card>
      {!thin && (
        <div className="grid grid-cols-3 gap-3 desk:hidden">
          {rates.map((rate) => <StatTile key={rate.label} label={rate.label} note={rate.note}>{rate.figure}</StatTile>)}
        </div>
      )}
      <div className="flex flex-col gap-4 desk:grid desk:grid-cols-2">
        <RBars results={stats.results} without={overall.trades - stats.results.length} />
        <Rules stats={stats} currency={currency} />
      </div>
      <section aria-label="Where it comes from" className="glass flex flex-col gap-3 rounded-panel p-5 desk:p-6">
        <h3 className="eyebrow text-ink-2!">Where it comes from</h3>
        <Groups groups={groups} currency={currency} />
      </section>
      <p className="text-small text-ink-2">
        After fees. Under {MIN_GROUP} trades in a group is too few to judge.
        {solana && Number(solana.otherFees) > 0 && ` Another ${formatSol(Number(solana.otherFees))} went on failed attempts and reclaiming deposits.`}
        {stats.open > 0 && ` ${stats.open} without a P&L, not counted.`}
        {needDetails > 0 && ` ${needDetails} ${needDetails === 1 ? "needs" : "need"} details, not counted.`}
      </p>
    </>
  );
}

/** The running total, trade by trade. */
function NetCurve({ curve, currency }: { curve: CurvePoint[]; currency: string }) {
  const day = (point: CurvePoint) => dayMonth(instantParts(new Date(point.at).toISOString()).date);
  const unit = minorPerUnit(currency);
  const last = curve[curve.length - 1];
  const totals = [0, ...curve.map((point) => point.total)];
  const chart = {
    lines: [{ points: totals.map((total, index): [number, number] => [index, total / unit]), tips: curve.map((point) => `${day(point)}: ${formatPnl(point.net, currency)}, ${formatPnl(point.total, currency)} in all`) }],
    label: `Running total over ${curve.length} trades from ${day(curve[0])} to ${day(last)}: from zero to ${formatPnl(last.total, currency)}, highest ${formatPnl(Math.max(...totals), currency)}, lowest ${formatPnl(Math.min(...totals), currency)}`,
    from: day(curve[0]),
    to: day(last),
    format: (value: number) => value.toLocaleString("en-GB", { maximumFractionDigits: 6 }),
  };
  return (
    <div>
      <LineChart {...chart} width={330} height={180} className="desk:hidden" />
      <LineChart {...chart} width={660} height={260} className="max-desk:hidden" />
    </div>
  );
}

/** Trades that kept the rules marked on them against those that broke one. */
function Rules({ stats: { byRules, brokenRules }, currency }: { stats: TradingStats; currency: string }) {
  const broken = byRules.find((group) => group.key === "broken");
  const enough = byRules.length === 2 && byRules.every((group) => group.enough);
  return (
    <section aria-label="What broken rules cost" className="glass flex min-w-0 flex-col gap-3 rounded-panel p-5 desk:p-6">
      <h3 className="eyebrow text-ink-2!">What broken rules cost</h3>
      {byRules.length === 0 ? (
        <p className="text-ink-2">Mark the rules on a trade’s page and they show here.</p>
      ) : (
        <>
          <p className="text-title text-balance">
            {enough && broken ? <>Trades that broke a rule: <Pnl minor={broken.net} currency={currency} /></> : "Too few trades to compare yet"}
          </p>
          <GroupBars rows={byRules} currency={currency} />
          {brokenRules.length > 0 && (
            <div className="border-t border-line pt-3">
              <h4 className="text-small text-ink-2">Broken most</h4>
              <ul>
                {brokenRules.slice(0, 3).map((rule) => (
                  <li key={rule.name} className="flex justify-between gap-3 py-1 text-sm">
                    <span className="min-w-0 wrap-anywhere">{rule.name}</span>
                    <span className="mono">{rule.trades}×</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
