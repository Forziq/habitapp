import { Card } from "@/components/Card";
import { SolanaSync } from "@/components/SolanaSync";
import { formatPnl, formatSol, MIN_GROUP, SOL_CURRENCY, toMinor } from "@/lib/trading";
import type { StatsRange } from "@/server/queries";
import type { SolanaStatus } from "@/server/services/solana-sync";
import type { StatsResult } from "@/server/services/trading";
import { Groups } from "../Groups";
import { NetFigure } from "../shared";
import { ENOUGH, NetCurve, percent, RangeChips, Rules, TooFew } from "../Stats";

type HeroProps = {
  stats: StatsResult;
  wallet: SolanaStatus;
  now: number;
  range: StatsRange;
  ranges: { value: StatsRange; label: string }[];
  onRange: (range: StatsRange) => void;
};

const amount = (minor: number | null) => (minor === null ? "–" : formatPnl(Math.round(minor), SOL_CURRENCY));

/** What the wallet's trades came to, in SOL and in euro, with the way there. */
export function SolanaHero({ stats: { stats, solana }, wallet, now, range, ranges, onRange }: HeroProps) {
  const { overall, curve } = stats;
  const label = ranges.find((one) => one.value === range)?.label ?? "all";
  const rates = [
    { label: "Won", note: `${overall.wins} of ${overall.trades}`, figure: percent(overall.winRate) },
    { label: "Average win", figure: amount(overall.avgWin) },
    { label: "Average loss", figure: amount(overall.avgLoss) },
  ];
  return (
    <Card as="section" hero aria-label="Net P&L" className="flex flex-col gap-5 p-5 desk:p-7">
      <RangeChips range={range} ranges={ranges} onRange={onRange} />
      <div className="flex flex-col gap-5 desk:grid desk:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] desk:gap-10">
        <div className="flex min-w-0 flex-col">
          <h2 className="eyebrow text-ink-2!">Net, {label}</h2>
          {overall.trades === 0 ? <p className="text-[2.25rem] font-medium leading-tight text-ink-2">No results</p> : <NetFigure minor={overall.net} currency={SOL_CURRENCY} />}
          {overall.trades > 0 && (
            <p className="mt-1 text-sm text-ink-2">
              {solana?.eurNet && <><span className="mono text-lg text-ink">{formatPnl(toMinor(solana.eurNet), "EUR")}</span> · </>}
              <span className="mono">{overall.trades}</span> {overall.trades === 1 ? "trade" : "trades"}
            </p>
          )}
          {overall.trades >= ENOUGH ? (
            <dl className="mt-4 divide-y divide-line border-t border-line desk:mt-auto">
              {rates.map((rate) => (
                <div key={rate.label} className="flex items-baseline justify-between gap-3 py-2.5">
                  <dt className="text-small text-ink-2">{rate.label}{rate.note && <>, <span className="mono">{rate.note}</span></>}</dt>
                  <dd className="mono text-lg font-medium">{rate.figure}</dd>
                </div>
              ))}
            </dl>
          ) : overall.trades > 0 && <TooFew trades={overall.trades} />}
        </div>
        {curve.length > 1 && <NetCurve curve={curve} currency={SOL_CURRENCY} />}
      </div>
      <div className="border-t border-line pt-3"><SolanaSync status={wallet} now={now} /></div>
    </Card>
  );
}

/** Where the result comes from: how long trades were held first, which only the chain can say this exactly. */
export function SolanaBreakdown({ stats: { stats, solana } }: { stats: StatsResult }) {
  if (!solana || stats.overall.trades === 0) return null;
  const groups = [
    { name: "Held", rows: solana.byHold },
    { name: "Token’s age", rows: solana.byAge },
    { name: "Bought on", rows: solana.byVenue },
    { name: "Setup", rows: stats.bySetup },
    { name: "Weekday", rows: stats.byWeekday },
    { name: "Hour", rows: stats.byHour },
    { name: "Felt", rows: stats.byEmotion },
    { name: "Mood", rows: stats.byMood },
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 desk:grid desk:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] desk:items-start">
        <section aria-label="Where it comes from" className="glass flex min-w-0 flex-col gap-3 rounded-panel p-5 desk:p-6">
          <h2 className="eyebrow text-ink-2!">Where it comes from</h2>
          <Groups groups={groups} currency={SOL_CURRENCY} />
        </section>
        <Rules stats={stats} currency={SOL_CURRENCY} />
      </div>
      <p className="text-small text-ink-2">
        After fees. Under {MIN_GROUP} trades in a group is too few to judge.
        {Number(solana.otherFees) > 0 && ` Another ${formatSol(Number(solana.otherFees))} went on failed attempts and reclaiming deposits.`}
      </p>
    </div>
  );
}
