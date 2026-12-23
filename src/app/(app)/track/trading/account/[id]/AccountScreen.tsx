"use client";

import { ChartCandlestick, Pencil, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { LineChart } from "@/components/LineChart";
import { ListGroup } from "@/components/ListGroup";
import { Menu } from "@/components/Menu";
import { Meter } from "@/components/Meter";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { StatTile } from "@/components/StatTile";
import { useToast } from "@/components/Toast";
import { dayMonth, shortDate } from "@/lib/dates";
import { currencySymbol } from "@/lib/money";
import { roomToday, RULE_LABELS, shortMoney, STAGE_LABELS, type DrawdownKind, type PropDay } from "@/lib/prop-firm";
import { formatPnl, SOURCE_LABELS } from "@/lib/trading";
import { removeFirmRules } from "@/server/actions/trading";
import type { AccountViewData } from "@/server/queries";
import type { PropAccount } from "@/server/services/prop-firms";
import { StateBadge } from "../../PropAccounts";
import { TradeListRow } from "../../rows";
import { TradeSheet } from "../../TradeForm";
import { RulesSheet } from "./RulesSheet";

const FLOOR_WORDS: Record<DrawdownKind, string> = { static: "and it stays there", end_of_day: "moves when the day ends", intraday: "moves with every trade" };

/** One trading account: with a prop firm's rules, what can still be lost today and how far the target is. */
export function AccountScreen({ today, mode, account, trades, lists }: AccountViewData) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [logging, setLogging] = useState(false);
  const { prop } = account;

  async function removeRules() {
    const result = await removeFirmRules(account.id, true);
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast("Rules removed. The trades stay", {
      action: {
        label: "Undo",
        onClick: async () => {
          const back = await removeFirmRules(account.id, false);
          if (!back.ok) toast(back.error, { tone: "error" });
        },
      },
    });
  }

  const latest = (
    <Section label="Latest trades">
      {trades.length > 0 ? (
        <ListGroup label="Latest trades">{trades.map((trade) => <TradeListRow key={trade.id} trade={trade} showDay />)}</ListGroup>
      ) : (
        <EmptyState icon={ChartCandlestick} title="No trades in this account yet" className="py-6" />
      )}
    </Section>
  );
  const logButton = <Button onClick={() => setLogging(true)}><Plus aria-hidden strokeWidth={2} className="size-4.5" />Log a trade</Button>;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={account.name}
        back={{ href: "/track/trading", label: "Trading" }}
        subtitle={prop ? `${prop.firm} · ${STAGE_LABELS[prop.stage].toLowerCase()}` : `${SOURCE_LABELS[account.source]} · ${account.currency}`}
        actions={
          prop && (
            <Menu
              label="More"
              items={[
                { label: "Edit the rules", icon: Pencil, onSelect: () => setEditing(true) },
                { label: "Remove the rules", icon: Trash2, tone: "danger", onSelect: () => void removeRules() },
              ]}
            />
          )
        }
      />
      {prop ? (
        <div className="flex flex-col gap-6 desk:grid desk:grid-cols-2 desk:items-start">
          <div className="flex min-w-0 flex-col gap-3">
            <Hero prop={prop}>{logButton}</Hero>
            <div className="grid grid-cols-3 gap-3">
              <StatTile label="Balance"><span className="text-base desk:text-2xl">{shortMoney(Math.round(prop.status.balance / 100) * 100, prop.currency)}</span></StatTile>
              <StatTile label="Days"><span className="text-base desk:text-2xl">{prop.status.daysTraded}</span></StatTile>
              <StatTile label="Payout"><span className="text-base desk:text-2xl">{prop.nextPayout ? dayMonth(prop.nextPayout) : "–"}</span></StatTile>
            </div>
          </div>
          <Rules prop={prop} />
          {prop.status.days.length > 1 && <BalanceChart prop={prop} days={prop.status.days} />}
          {latest}
        </div>
      ) : (
        <>
          <EmptyState icon={ShieldCheck} title="How much can you still lose today?" message="Add your prop firm’s rules to see it here." className="py-8">
            <Button onClick={() => setEditing(true)}>Add the firm’s rules</Button>
          </EmptyState>
          {latest}
        </>
      )}
      <RulesSheet open={editing} onClose={() => setEditing(false)} account={account} today={today} />
      <TradeSheet open={logging} onClose={() => setLogging(false)} lists={lists} kind={mode} account={account} onCreated={(id) => router.push(`/track/trading/${id}`)} />
    </div>
  );
}

/** The one big thing: what can still be lost before a rule breaks. */
function Hero({ prop, children }: { prop: PropAccount; children: ReactNode }) {
  const { status, rules, currency, today, unfinished } = prop;
  const { left, rule } = roomToday(status);
  const whole = rule === "daily_loss" ? status.daily!.limit : rules.drawdownMinor;
  const money = (minor: number) => shortMoney(minor, currency);
  const figure = money(left);
  return (
    <Card as="section" hero aria-label="Left to lose today" className="flex flex-col gap-4 p-5 desk:p-7">
      <div className="flex min-h-6 flex-wrap items-center justify-between gap-2">
        <h2 className="eyebrow">Left to lose today</h2>
        <StateBadge status={status} />
      </div>
      <div>
        <p className={`mono whitespace-nowrap font-medium leading-tight tracking-[-0.03em] ${figure.length > 8 ? "text-[2.5rem]" : "text-[3.25rem]"} desk:text-[3.75rem] ${left === 0 ? "text-danger" : ""}`}>{figure}</p>
        <p className="mt-1 text-sm text-ink-2">
          to the {RULE_LABELS[rule]}{rule === "drawdown" && <> at <span className="mono">{money(status.drawdown.floor)}</span></>}
          {" · "}today <span className="mono">{formatPnl(status.today, currency)}</span>
        </p>
      </div>
      <Meter part={left / whole} label={`${figure} left of ${money(whole)}`} />
      {status.broken && <p className="text-sm text-danger">The {RULE_LABELS[status.broken.rule]} was broken {status.broken.day === today ? "today" : `on ${shortDate(status.broken.day)}`}.</p>}
      {unfinished > 0 && <p className="flex flex-wrap items-center gap-2 text-sm text-ink-2"><Badge tone="warn">Not counted</Badge>{unfinished} {unfinished === 1 ? "trade" : "trades"} without a result</p>}
      {children}
    </Card>
  );
}

function RuleRow({ name, figure, meter, children }: { name: string; figure: ReactNode; meter: ReactNode; children: ReactNode }) {
  return (
    <li className="flex flex-col gap-2 px-5 py-4">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-medium">{name}</span>
        <span className="mono text-right font-medium">{figure}</span>
      </div>
      {meter}
      <p className="text-small text-ink-2">{children}</p>
    </li>
  );
}

/** Every rule as a figure and a bar. A fuller bar is always better, except for the best day, which has a mark to stay under. */
function Rules({ prop: { status, rules, currency } }: { prop: PropAccount }) {
  const { target, daily, drawdown, consistency, profit } = status;
  const money = (minor: number) => shortMoney(minor, currency);
  const mono = (minor: number) => <span className="mono">{money(minor)}</span>;
  return (
    <Section label="Rules">
      <ul aria-label="Rules" className="glass divide-y divide-line overflow-hidden rounded-panel">
        {target && (
          <RuleRow name="Profit target" figure={`${money(profit)} of ${money(target.goal)}`} meter={<Meter part={target.part} label={`${Math.floor(target.part * 100)}% of the profit target`} />}>
            {target.left > 0 ? <>{mono(target.left)} to go</> : "Reached"}
          </RuleRow>
        )}
        {daily && (
          <RuleRow name="Daily loss limit" figure={`${money(daily.left)} left`} meter={<Meter part={daily.left / daily.limit} label={`${money(daily.left)} left of ${money(daily.limit)}`} />}>
            {mono(daily.limit)} a day
          </RuleRow>
        )}
        <RuleRow name="Drawdown" figure={`${money(drawdown.left)} left`} meter={<Meter part={drawdown.left / rules.drawdownMinor} label={`${money(drawdown.left)} left to the floor`} />}>
          Floor at {mono(drawdown.floor)}, {FLOOR_WORDS[rules.drawdownKind]}
        </RuleRow>
        {consistency && (
          <RuleRow
            name="Best day"
            figure={consistency.share === null ? "–" : `${consistency.share}%`}
            meter={<Meter part={(consistency.share ?? 0) / 100} mark={consistency.limit / 100} label={`Best day ${consistency.share ?? 0}% of the profit, ${consistency.limit}% at most`} />}
          >
            <span className="mono">{consistency.limit}%</span> of the profit at most.{" "}
            {consistency.best && !consistency.kept && consistency.profitNeeded !== null && <>{shortDate(consistency.best.day)} made {mono(consistency.best.net)}: evens out at {mono(consistency.profitNeeded)} profit.</>}
          </RuleRow>
        )}
      </ul>
    </Section>
  );
}

/** The profit day by day, with the floor under it. */
function BalanceChart({ prop: { rules, currency, status }, days }: { prop: PropAccount; days: PropDay[] }) {
  const units = (minor: number) => (minor - rules.sizeMinor) / 100;
  const chart = (width: number, height: number, className: string) => (
    <LineChart
      width={width}
      height={height}
      className={className}
      label={`Profit over ${days.length} days, now ${shortMoney(status.profit, currency)}, with the floor ${shortMoney(status.drawdown.left, currency)} below`}
      from={dayMonth(days[0].day)}
      to={dayMonth(days[days.length - 1].day)}
      format={(value) => (Math.abs(value) >= 1000 ? `${value < 0 ? "−" : ""}${currencySymbol(currency)}${Math.abs(value) / 1000}k` : shortMoney(value * 100, currency))}
      lines={[
        { points: [[0, 0], ...days.map((day, i): [number, number] => [i + 1, units(day.balance)])], tips: days.map((day) => `${shortDate(day.day)}: ${formatPnl(day.net, currency)}`) },
        { points: [[0, units(rules.sizeMinor - rules.drawdownMinor)], ...days.map((day, i): [number, number] => [i + 1, units(day.floor)])], dashed: true, name: "floor" },
      ]}
    />
  );
  return (
    <Section label="Profit and floor">
      <Card className="p-5">
        {chart(320, 180, "desk:hidden")}
        {chart(520, 260, "max-desk:hidden")}
      </Card>
    </Section>
  );
}
