import { ChartNoAxesColumn } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { Ring } from "@/components/Ring";
import { Section } from "@/components/Section";
import { StatTile } from "@/components/StatTile";
import { formatPips } from "@/lib/forex";
import { formatPnl, formatR, formatSol, isTradeKind, KIND_LABELS, MIN_GROUP, SOURCE_LABELS, toMinor, TRADE_KINDS, TRADE_SOURCES } from "@/lib/trading";
import { getTradingStatsView } from "@/server/queries";
import { FilterBar, type FilterGroup } from "../FilterBar";
import { defaultRange, NetFigure, RANGES, rangeOf } from "../shared";
import { GroupBars, Groups } from "./Groups";
import { NetCurve } from "./NetCurve";

const PATH = "/track/trading/stats";
/** Under this many trades a rate says more about luck than about trading. */
const ENOUGH = 10;

const percent = (rate: number | null) => (rate === null ? "–" : `${Math.round(rate * 100)}%`);

export default async function TradingStatsPage({ searchParams }: { searchParams: Promise<{ days?: string; kind?: string; source?: string; currency?: string }> }) {
  const { days, kind: askedKind, source: askedSource, currency: asked } = await searchParams;
  const kind = isTradeKind(askedKind) ? askedKind : "live";
  const source = TRADE_SOURCES.find((value) => value === askedSource);
  const range = rangeOf(days, defaultRange(kind, "90"));
  const { currency, currencies, needDetails, stats, solana, sources } = await getTradingStatsView({ days: range.days, kind, source, currency: asked && /^[A-Z]{3}$/.test(asked) ? asked : undefined });
  const { overall, curve } = stats;

  const filters: FilterGroup[] = [
    { key: "days", legend: "Dates", options: RANGES.map(({ value, label }) => ({ value, label })), value: range.value },
    { key: "source", legend: "Market", options: sources.map((value) => ({ value, label: SOURCE_LABELS[value] })), value: source ?? "", none: "All markets" },
    { key: "kind", legend: "Type", options: TRADE_KINDS.map((value) => ({ value, label: KIND_LABELS[value] })), value: kind },
    ...(currencies.length > 1 && currency ? [{ key: "currency", legend: "Currency", options: currencies.map((value) => ({ value, label: value })), value: currency }] : []),
  ];
  const header = <PageHeader title="Trading stats" back={{ href: "/track/trading", label: "Trading" }} />;

  if (currency === null || overall.trades === 0) {
    const left = [stats.open > 0 && `Without a P&L: ${stats.open}.`, needDetails > 0 && `Needing details: ${needDetails}.`].filter(Boolean).join(" ");
    return (
      <div className="flex flex-col gap-6">
        {header}
        <FilterBar path={PATH} groups={filters} />
        <EmptyState icon={ChartNoAxesColumn} title="Nothing to count yet" message={left || `No ${KIND_LABELS[kind].toLowerCase()} trades with a P&L here.`}>
          <Button variant="quiet" href="/track/trading">Open the journal</Button>
        </EmptyState>
      </div>
    );
  }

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
  const thin = overall.trades < ENOUGH;

  return (
    <div className="flex flex-col gap-6">
      {header}
      <FilterBar path={PATH} groups={filters} />

      <Card as="section" hero aria-label="Net P&L" className="flex flex-col gap-4 p-5 desk:grid desk:grid-cols-[minmax(0,1fr)_minmax(0,2.4fr)] desk:gap-10 desk:p-8">
        <div className="flex flex-col">
          <h2 className="eyebrow">Net, {range.days === null ? "all dates" : range.label}</h2>
          <NetFigure minor={overall.net} currency={currency} />
          {overall.pips !== null && <p className="mono text-sm text-ink-2">{formatPips(overall.pips)}{source !== "forex" && " in forex"}</p>}
          {solana?.eurNet && <p className="mono text-sm text-ink-2">{formatPnl(toMinor(solana.eurNet), "EUR")}</p>}
          {!thin && (
            <dl className="mt-auto divide-y divide-line border-t border-line max-desk:hidden">
              {rates.map(({ label, note, figure }) => (
                <div key={label} className="flex items-baseline justify-between gap-3 py-3.5">
                  <dt className="text-small text-ink-2">{label}, {note}</dt>
                  <dd className="mono text-lg font-medium">{figure}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        {curve.length > 1 && (
          <div>
            <NetCurve curve={curve} currency={currency} width={320} height={170} className="desk:hidden" />
            <NetCurve curve={curve} currency={currency} width={700} height={300} className="max-desk:hidden" />
          </div>
        )}
      </Card>

      {thin ? (
        <Card as="section" aria-label="Not enough trades yet" className="flex items-center gap-5 p-5 desk:max-w-xl desk:p-6">
          <Ring node part={overall.trades / ENOUGH} label={`${overall.trades} of ${ENOUGH} trades`} className="size-24">
            <span className="mono text-xl font-medium">{overall.trades}/{ENOUGH}</span>
          </Ring>
          <div>
            <h2 className="text-title">Not enough trades yet</h2>
            <p className="text-sm text-ink-2">Rates start at {ENOUGH}, so one lucky day can’t fool you.</p>
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-3 gap-3 desk:hidden">
          {rates.map(({ label, note, figure }) => <StatTile key={label} label={label} note={note}>{figure}</StatTile>)}
        </div>
      )}

      <div className="flex flex-col gap-6 desk:grid desk:grid-cols-2 desk:items-start">
        <Section label="Where it comes from"><Groups groups={groups} currency={currency} /></Section>
        <Section label="By weekday" className="max-desk:hidden"><div className="glass rounded-panel p-6"><GroupBars rows={stats.byWeekday} currency={currency} /></div></Section>
      </div>
      <p className="text-small text-ink-2">
        After fees. Under {MIN_GROUP} trades in a group is too few to judge.
        {solana && Number(solana.otherFees) > 0 && ` Another ${formatSol(Number(solana.otherFees))} went on failed attempts and reclaiming deposits.`}
        {stats.open > 0 && ` ${stats.open} without a P&L, not counted.`}
        {needDetails > 0 && ` ${needDetails} ${needDetails === 1 ? "needs" : "need"} details, not counted.`}
      </p>
    </div>
  );
}
