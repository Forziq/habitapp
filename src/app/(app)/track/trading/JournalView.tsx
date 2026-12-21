"use client";

import { ChartNoAxesColumn, FileUp, History, Tags } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/Button";
import { Card, SectionLabel } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { Field } from "@/components/Field";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { shortDate } from "@/lib/dates";
import { KIND_LABELS, LOGGED_SOURCES, NO_TRADE_LABELS, PLAN_STATUS_LABELS, SOURCE_LABELS, TRADE_KINDS, tradeName, type TradeKind } from "@/lib/trading";
import type { PlanRow } from "@/server/services/trade-plans";
import type { TradingLists } from "@/server/services/trading";
import type { DayView } from "@/server/services/trading-days";
import { PlanSheet } from "./PlanForm";
import { PlanStatusButtons } from "./PlanStatus";
import { dayTitle, PlanListRow, TradeListRow } from "./rows";
import { SessionCard, sessionLine } from "./SessionCard";
import { RANGES } from "./shared";
import { TradeSheet } from "./TradeForm";
import { WrapUpCard } from "./WrapUp";

type Props = {
  today: string;
  current: DayView;
  /** Plans whose day is over with nothing said about what came of them. */
  unanswered: PlanRow[];
  days: DayView[];
  next: number | null;
  lists: TradingLists;
  range: string;
  source: string;
  kind: TradeKind | "";
  tag: string;
};

const linkClass = "text-small -my-3 flex min-h-11 min-w-11 items-center justify-center rounded-control px-1 font-semibold text-accent-text hover:underline";

/** The trading journal: plans waiting for an answer, today, then the days, newest first. */
export function JournalView({ today, current, unanswered, days, next, lists, range, source, kind, tag }: Props) {
  const router = useRouter();
  const [logging, setLogging] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [other, setOther] = useState("");
  const icon = { strokeWidth: 1.75, className: "size-5 text-ink-2", "aria-hidden": true } as const;
  // Today's session and wrap-up have their own cards above, so today is listed for its plans and trades.
  const listed = days.filter((day) => day.date !== today || day.plans.length + day.trades.length > 0);

  function filter(change: Record<string, string>) {
    const query = new URLSearchParams(Object.entries({ days: range, source, kind, tag, ...change }).filter(([, value]) => value));
    router.replace(`/track/trading?${query}`, { scroll: false });
  }

  return (
    <div className="space-y-5 desk:max-w-3xl">
      <PageHeader
        title="Trading"
        back={{ href: "/track", label: "Track" }}
      />

      {unanswered.length > 0 && (
        <section aria-label="What happened?" className="space-y-1.5">
          <SectionLabel>What happened?</SectionLabel>
          {unanswered.map((plan) => (
            <Card key={plan.id} className="space-y-3 p-4">
              <div>
                <Link href={`/track/trading/plan/${plan.id}`} className="flex min-h-11 items-center font-semibold hover:underline">{tradeName(plan, "Planned trade")}</Link>
                <p className="text-small text-ink-2">{[shortDate(plan.day), PLAN_STATUS_LABELS[plan.status], plan.entryPrice && `entry ${plan.entryPrice}`].filter(Boolean).join(" · ")}</p>
              </div>
              <PlanStatusButtons plan={plan} lists={lists} ask />
            </Card>
          ))}
        </section>
      )}

      <SessionCard session={current.session} title="Today's session" trailing={<Link href={`/track/trading/day/${today}`} className={`ml-auto ${linkClass}`}>Open day</Link>}>
        <Button onClick={() => setLogging(true)}>Log a trade</Button>
        <Button variant="quiet" onClick={() => setPlanning(true)}>Add plan</Button>
      </SessionCard>
      <WrapUpCard day={current} isToday />

      <ListGroup label="More">
        <ListRow href="/track/trading/stats" leading={<ChartNoAxesColumn {...icon} />} title="Stats" />
        <ListRow href="/track/trading?kind=backtest" leading={<History {...icon} />} title="Backtests" />
        <ListRow href="/track/trading/import" leading={<FileUp {...icon} />} title="Import a CSV" />
        <ListRow href="/track/trading/lists" leading={<Tags {...icon} />} title="Accounts, tags and rules" />
      </ListGroup>

      <section aria-label="Days" className="space-y-3">
        <div className="grid grid-cols-2 gap-3 desk:grid-cols-4">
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
          <Field
            as="select"
            id="filter-kind"
            label="Type"
            value={kind}
            // Backtests are dated by their chart, so picking them shows every date.
            onChange={(e) => filter({ kind: e.target.value, ...(e.target.value === "backtest" && { days: "all" }) })}
          >
            <option value="">All</option>
            {TRADE_KINDS.map((value) => (
              <option key={value} value={value}>{KIND_LABELS[value]}</option>
            ))}
          </Field>
          <Field as="select" id="filter-tag" label="Tag" value={tag} onChange={(e) => filter({ tag: e.target.value })}>
            <option value="">All</option>
            {lists.tags.map(({ id, name }) => (
              <option key={id} value={name}>{name}</option>
            ))}
          </Field>
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (other) router.push(`/track/trading/day/${other}`);
          }}
          className="flex items-end gap-3"
        >
          <Field id="open-day" label="Open another day" type="date" figure required max={today} value={other} onChange={(e) => setOther(e.target.value)} className="flex-1 desk:max-w-xs" />
          <Button type="submit" variant="quiet">Open</Button>
        </form>
        {listed.length === 0 ? (
          <EmptyState title="Nothing here" message={source || kind || tag ? "Try another filter." : "Plan a trade, log one, or import a CSV from your platform."} />
        ) : (
          listed.map((day) => <DayGroup key={day.date} day={day} today={today} />)
        )}
        {next !== null && <p className="text-small px-1 text-ink-2">Showing the latest {days.reduce((sum, day) => sum + day.trades.length, 0)} trades. Pick a shorter range to see fewer.</p>}
      </section>

      <TradeSheet open={logging} onClose={() => setLogging(false)} lists={lists} kind={kind || "live"} onCreated={(id) => router.push(`/track/trading/${id}`)} />
      <PlanSheet open={planning} onClose={() => setPlanning(false)} lists={lists} day={today} today={today} />
    </div>
  );
}

/** One day: its session plan, planned trades, trades and wrap-up, each a row that opens it. */
function DayGroup({ day, today }: { day: DayView; today: string }) {
  const { date, session, plans, trades, wrapUp } = day;
  const href = `/track/trading/day/${date}`;
  const title = dayTitle(date, today);
  const above = date === today;
  const wrapped = wrapUp && (wrapUp.noTradesReason ? `No trades: ${NO_TRADE_LABELS[wrapUp.noTradesReason].toLowerCase()}` : wrapUp.comment || (wrapUp.screenshots.length > 0 ? "Screenshots" : null));
  return (
    <section aria-label={title} className="space-y-1.5">
      <SectionLabel as="h3" trailing={<Link href={href} aria-label={`Open day: ${title}`} className={`ml-auto ${linkClass}`}>Open day</Link>}>
        {title} · {session.trades} {session.trades === 1 ? "trade" : "trades"}
      </SectionLabel>
      <ListGroup label={title}>
        {!above && (session.plan || session.bias || session.mood) && <ListRow href={href} title={<span className="line-clamp-1">{session.plan ?? "Session"}</span>} subtitle={`Session plan · ${sessionLine(session)}`} />}
        {plans.map((plan, index) => <PlanListRow key={`plan-${plan.id}`} plan={plan} index={Math.min(index, 12)} />)}
        {trades.map((trade, index) => <TradeListRow key={trade.id} trade={trade} index={Math.min(index, 12)} />)}
        {!above && wrapped && <ListRow href={href} title={<span className="line-clamp-1">{wrapped}</span>} subtitle={["Wrap-up", wrapUp?.noTradesReason && wrapUp.comment, wrapUp?.coach && "reviewed"].filter(Boolean).join(" · ")} />}
      </ListGroup>
    </section>
  );
}
