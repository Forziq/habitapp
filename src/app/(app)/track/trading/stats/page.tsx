import { Chip } from "@/components/Chip";
import { SectionLabel, StatCard } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { MIN_GROUP, type StatGroup } from "@/lib/trading";
import { getTradingStatsView } from "@/server/queries";
import { Pnl, RANGES, RValue, rangeOf } from "../shared";

const percent = (rate: number | null) => (rate === null ? "–" : `${Math.round(rate * 100)}%`);

export default async function TradingStatsPage({ searchParams }: { searchParams: Promise<{ days?: string; currency?: string }> }) {
  const { days, currency: asked } = await searchParams;
  const range = rangeOf(days, "90");
  const { currency, currencies, stats } = await getTradingStatsView({ days: range.days, currency: asked && /^[A-Z]{3}$/.test(asked) ? asked : undefined });
  const { overall } = stats;
  const link = (change: Record<string, string>) => `/track/trading/stats?${new URLSearchParams({ days: range.value, ...(asked && { currency: asked }), ...change })}`;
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
      <nav aria-label="Dates" className="flex flex-wrap gap-x-1.5">
        {RANGES.map(({ value, label }) => (
          <Chip key={value} href={link({ days: value })} selected={value === range.value}>{label}</Chip>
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
        <EmptyState title="No closed trades in these dates" message={stats.open > 0 ? `${stats.open} still open.` : undefined} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 desk:grid-cols-4">
            <StatCard label="Net P&L" size="md" note={`${overall.trades} closed ${overall.trades === 1 ? "trade" : "trades"}`}><Pnl minor={overall.net} currency={currency} className="text-xl" /></StatCard>
            <StatCard label="Win rate" size="md" note={`${overall.wins} won, ${overall.losses} lost`}><span className="text-xl">{percent(overall.winRate)}</span></StatCard>
            <StatCard label="Average R" size="md" note={`${overall.rTrades} with a stop`}><span className="text-xl"><RValue r={overall.avgR} /></span></StatCard>
            <StatCard label="Expectancy" size="md" note="Average per trade"><Pnl minor={overall.expectancy} currency={currency} className="text-xl" /></StatCard>
          </div>
          <p className="text-small px-1 text-ink-2">
            P&amp;L is after fees. Groups with fewer than {MIN_GROUP} trades are too small to judge.{stats.open > 0 && ` ${stats.open} open, not counted.`}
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
