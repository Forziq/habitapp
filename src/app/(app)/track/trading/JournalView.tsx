"use client";

import { ChartNoAxesColumn, FileUp, Tags } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/Button";
import { Card, SectionLabel } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { Field } from "@/components/Field";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { shortDate } from "@/lib/dates";
import { BIAS_LABELS, DIRECTION_LABELS, LOGGED_SOURCES, MOOD_LABELS, SOURCE_LABELS } from "@/lib/trading";
import type { SessionView, TradeRow, TradingLists } from "@/server/services/trading";
import { SessionSheet } from "./SessionSheet";
import { Pnl, RANGES, RValue } from "./shared";
import { TradeSheet } from "./TradeForm";

type Props = {
  today: string;
  trades: TradeRow[];
  next: number | null;
  session: SessionView;
  lists: TradingLists;
  range: string;
  source: string;
  tag: string;
};

/** The trading journal: today's session, then the trades, newest first. */
export function JournalView({ today, trades, next, session, lists, range, source, tag }: Props) {
  const router = useRouter();
  const [logging, setLogging] = useState(false);
  const [planning, setPlanning] = useState(false);
  const icon = { strokeWidth: 1.75, className: "size-5 text-ink-2", "aria-hidden": true } as const;

  function filter(change: Record<string, string>) {
    const query = new URLSearchParams(Object.entries({ days: range, source, tag, ...change }).filter(([, value]) => value));
    router.replace(`/track/trading?${query}`, { scroll: false });
  }

  return (
    <div className="space-y-5 desk:max-w-3xl">
      <PageHeader
        title="Trading"
        back={{ href: "/track", label: "Track" }}
      />

      <Card as="section" aria-label="Today's session" className="space-y-3 p-4">
        <SectionLabel>Today&apos;s session</SectionLabel>
        {session.plan ? <p className="whitespace-pre-line break-words">{session.plan}</p> : <p className="text-ink-2">No plan written yet.</p>}
        <p className="text-small text-ink-2">
          {[
            session.bias && `Bias: ${BIAS_LABELS[session.bias].toLowerCase()}`,
            session.mood && `Mood: ${session.mood} (${MOOD_LABELS[session.mood].toLowerCase()})`,
            session.maxTrades ? `${session.trades} of ${session.maxTrades} trades` : `${session.trades} ${session.trades === 1 ? "trade" : "trades"} logged`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setLogging(true)}>Log a trade</Button>
          <Button variant="quiet" onClick={() => setPlanning(true)}>{session.plan ? "Edit session" : "Plan the session"}</Button>
        </div>
      </Card>

      <ListGroup label="More">
        <ListRow href="/track/trading/stats" leading={<ChartNoAxesColumn {...icon} />} title="Stats" />
        <ListRow href="/track/trading/import" leading={<FileUp {...icon} />} title="Import a CSV" />
        <ListRow href="/track/trading/lists" leading={<Tags {...icon} />} title="Accounts, tags and rules" />
      </ListGroup>

      <section aria-label="Trades" className="space-y-3">
        <div className="grid grid-cols-2 gap-3 desk:grid-cols-3">
          <Field as="select" id="filter-days" label="Dates" value={range} onChange={(e) => filter({ days: e.target.value })}>
            {RANGES.map(({ value, label }) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </Field>
          <Field as="select" id="filter-source" label="Market" value={source} onChange={(e) => filter({ source: e.target.value })}>
            <option value="">All</option>
            {LOGGED_SOURCES.map((value) => (
              <option key={value} value={value}>{SOURCE_LABELS[value]}</option>
            ))}
          </Field>
          <Field as="select" id="filter-tag" label="Tag" className="max-desk:col-span-2" value={tag} onChange={(e) => filter({ tag: e.target.value })}>
            <option value="">All</option>
            {lists.tags.map(({ id, name }) => (
              <option key={id} value={name}>{name}</option>
            ))}
          </Field>
        </div>
        {trades.length === 0 ? (
          <EmptyState title="No trades here" message={source || tag ? "Try another filter." : "Log one, or import a CSV from your platform."} />
        ) : (
          <ListGroup label="Trades">
            {trades.map((trade, index) => (
              <ListRow
                key={trade.id}
                index={Math.min(index, 12)}
                href={`/track/trading/${trade.id}`}
                title={<span className="font-medium">{trade.instrument} <span className="font-normal text-ink-2">{DIRECTION_LABELS[trade.direction].toLowerCase()}</span></span>}
                subtitle={[`${shortDate(trade.day)} ${trade.entryTime}`, trade.setup, trade.reviewed && "reviewed"].filter(Boolean).join(" · ")}
                after={
                  <span className="text-right">
                    <Pnl minor={trade.netMinor} currency={trade.currency} className="block" />
                    {trade.r !== null && <span className="text-small block text-ink-2"><RValue r={trade.r} /></span>}
                  </span>
                }
              />
            ))}
          </ListGroup>
        )}
        {next !== null && <p className="text-small px-1 text-ink-2">Showing the latest {trades.length}. Pick a shorter range to see fewer.</p>}
      </section>

      <TradeSheet open={logging} onClose={() => setLogging(false)} lists={lists} today={today} onCreated={(id) => router.push(`/track/trading/${id}`)} />
      <SessionSheet open={planning} onClose={() => setPlanning(false)} session={session} />
    </div>
  );
}
