import { Chip } from "@/components/Chip";
import { SectionLabel, StatCard } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { formatPips } from "@/lib/forex";
import { isTradeKind, KIND_LABELS, LOGGED_SOURCES, MIN_GROUP, SOURCE_LABELS, TRADE_KINDS, type StatGroup } from "@/lib/trading";
import { getTradingStatsView } from "@/server/queries";
import { defaultRange, Pnl, RANGES, RValue, rangeOf } from "../shared";

const percent = (rate: number | null) => (rate === null ? "–" : `${Math.round(rate * 100)}%`);

export default async function TradingStatsPage({ searchParams }: { searchParams: Promise<{ days?: string; kind?: string; source?: string; currency?: string }> }) {
  const { days, kind: askedKind, source: askedSource, currency: asked } = await searchParams;
  const kind = isTradeKind(askedKind) ? askedKind : "live";
  const source = LOGGED_SOURCES.find((value) => value === askedSource);
  const range = rangeOf(days, defaultRange(kind, "90"));
  const { currency, currencies, needDetails, stats } = await getTradingStatsView({ days: range.days, kind, source, currency: asked && /^[A-Z]{3}$/.test(asked) ? asked : undefined });
  const { overall } = stats;
  // Another type or market may not have trades in the chosen currency, so changing those drops it.
  const link = ({ currency: code, ...change }: Record<string, string>) =>
    `/track/trading/stats?${new URLSearchParams({ days: range.value, kind, ...(source && { source }), ...(code && { currency: code }), ...change })}`;
  const groups: [string, StatGroup[]][] = [
    ["By setup", stats.bySetup],
    ["By weekday", stats.byWeekday],
    ["By hour of entry", stats.byHour],
    ["By emotion", stats.byEmotion],
    ["By mood before trading", stats.byMood],
  ];
  return (
    <div className="space-y-5 desk:max-w-3xl">
      <PageHeader title="Trading stats" back={{ href: "/track/trading", label: "Trading" }} />
      <nav aria-label="Type" className="flex flex-wrap gap-x-1.5">
        {TRADE_KINDS.map((value) => (
          <Chip key={value} href={link({ kind: value, days: defaultRange(value, "90") })} selected={value === kind}>{KIND_LABELS[value]}</Chip>
        ))}
      </nav>
      <nav aria-label="Market" className="flex flex-wrap gap-x-1.5">
        <Chip href={link({ source: "" })} selected={!source}>All markets</Chip>
        {LOGGED_SOURCES.map((value) => (
          <Chip key={value} href={link({ source: value })} selected={value === source}>{SOURCE_LABELS[value]}</Chip>
        ))}
      </nav>
      <nav aria-label="Dates" className="flex flex-wrap gap-x-1.5">
        {RANGES.map(({ value, label }) => (
          <Chip key={value} href={link({ days: value, currency: asked ?? "" })} selected={value === range.value}>{label}</Chip>
        ))}
      </nav>
      {currencies.length > 1 && (
        <nav aria-label="Currency" className="flex flex-wrap gap-x-1.5">
          {currencies.map((code) => (
            <Chip key={code} href={link({ currency: code })} selected={code === currency}>{code}</Chip>
          ))}
        </nav>
      )}
      {currency === null || overall.trades === 0 ? (
        <EmptyState title={`No ${KIND_LABELS[kind].toLowerCase()} trades with a P&L here`} message={[stats.open > 0 && `Without a P&L: ${stats.open}.`, needDetails > 0 && `Needing details: ${needDetails}.`].filter(Boolean).join(" ") || undefined} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 desk:grid-cols-4">
            <StatCard label="Net P&L" size="md" note={`${overall.trades} closed ${overall.trades === 1 ? "trade" : "trades"}`}><Pnl minor={overall.net} currency={currency} className="text-xl" /></StatCard>
            <StatCard label="Win rate" size="md" note={`${overall.wins} won, ${overall.losses} lost`}><span className="text-xl">{percent(overall.winRate)}</span></StatCard>
            <StatCard label="Average R" size="md" note={`${overall.rTrades} with a stop`}><span className="text-xl"><RValue r={overall.avgR} /></span></StatCard>
            <StatCard label="Expectancy" size="md" note="Average per trade"><Pnl minor={overall.expectancy} currency={currency} className="text-xl" /></StatCard>
          </div>
          <p className="text-small px-1 text-ink-2">
            {overall.pips !== null && `${source === "forex" ? "Result" : "Forex result"}: ${formatPips(overall.pips)}. `}
            P&amp;L is after fees. Groups with fewer than {MIN_GROUP} trades are too small to judge.{stats.open > 0 && ` ${stats.open} without a P&L, not counted.`}
            {needDetails > 0 && ` ${needDetails} ${needDetails === 1 ? "needs" : "need"} details, not counted.`}
          </p>
          {groups.map(([title, rows]) => (
            <section key={title} aria-label={title} className="space-y-1.5">
              <SectionLabel>{title}</SectionLabel>
              <ListGroup label={title}>
                {rows.map((group) => (
                  <ListRow
                    key={group.key}
                    title={<span className={group.enough ? "font-medium" : "text-ink-2"}>{group.label}</span>}
                    subtitle={[`${group.trades} ${group.trades === 1 ? "trade" : "trades"}`, `${percent(group.winRate)} won`, !group.enough && "not enough data"].filter(Boolean).join(" · ")}
                    after={
                      <span className="text-right">
                        <Pnl minor={group.net} currency={currency} className={group.enough ? "block" : "block !text-ink-2"} />
                        {group.avgR !== null && <span className="text-small block text-ink-2"><RValue r={group.avgR} /></span>}
                      </span>
                    }
                  />
                ))}
              </ListGroup>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
