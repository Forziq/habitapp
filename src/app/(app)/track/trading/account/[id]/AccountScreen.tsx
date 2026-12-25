"use client";

import { ChartCandlestick, CircleAlert, Pencil, ShieldCheck, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { MoneyToggle } from "@/components/Calm";
import { EmptyState } from "@/components/EmptyState";
import { ListGroup } from "@/components/ListGroup";
import { Menu } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { useToast } from "@/components/Toast";
import { dayMonth, shortDate } from "@/lib/dates";
import { roomToday, RULE_LABELS, shortMoney, STAGE_LABELS, type DrawdownKind } from "@/lib/prop-firm";
import { formatPnl, SIDE_LABELS, SOURCE_LABELS } from "@/lib/trading";
import { removeFirmRules } from "@/server/actions/trading";
import type { AccountViewData } from "@/server/queries";
import type { PropAccount } from "@/server/services/prop-firms";
import { Ladder, LevelBar, ProfitAndFloor } from "../../charts/Account";
import { StateBadge } from "../../News";
import { TradeListRow } from "../../rows";
import { LeftOut, Rates } from "../../shared";
import { TradeSheet } from "../../TradeForm";
import { PracticeScreen } from "./PracticeScreen";
import { RulesSheet } from "./RulesSheet";

const chartedReal = ({ status, rules, currency }: PropAccount) => ({ status, currency, start: rules.sizeMinor, firstFloor: rules.sizeMinor - rules.drawdownMinor });

const FLOOR_WORDS: Record<DrawdownKind, string> = { static: "and it stays there", end_of_day: "moves when the day ends", intraday: "moves with every trade" };

/** One trading account: with a prop firm's rules, what can still be lost today and how far the target is. */
export function AccountScreen(props: AccountViewData) {
  return props.practice ? <PracticeScreen {...props} practice={props.practice} /> : <RealAccount {...props} />;
}

function RealAccount({ today, mode, account, trades, lists }: AccountViewData) {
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
    <Section label="Latest trades" aside={trades.length > 0 && <MoneyToggle className="on-field -my-3 -mr-3" />}>
      {trades.length > 0 ? (
        <ListGroup label="Latest trades">{trades.map((trade) => <TradeListRow key={trade.id} trade={trade} showDay />)}</ListGroup>
      ) : (
        <EmptyState icon={ChartCandlestick} title="No trades in this account yet" className="py-6" />
      )}
    </Section>
  );

  return (
    <div className="flex flex-col gap-5.5 desk:gap-6">
      <PageHeader
        title={account.name}
        back={{ href: "/track/trading", label: SIDE_LABELS.futures_forex }}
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
        <>
          <Hero prop={prop} onLog={() => setLogging(true)} onEdit={() => setEditing(true)} />
          <div className="flex flex-col gap-5.5 desk:grid desk:grid-cols-2 desk:items-start desk:gap-6">
            <Rules prop={prop} />
            <div className="flex min-w-0 flex-col gap-5.5 desk:gap-6">
              {prop.status.days.length > 1 && <Section label="Profit and floor"><div className="glass overflow-hidden rounded-panel py-4"><ProfitAndFloor account={chartedReal(prop)} days={prop.status.days} /></div></Section>}
              {latest}
            </div>
          </div>
        </>
      ) : (
        <>
          <EmptyState icon={ShieldCheck} title="How much can you still lose today?" message="Add your prop firm’s rules to see it here." className="py-8">
            <Button onClick={() => setEditing(true)}>Add the firm’s rules</Button>
          </EmptyState>
          {latest}
        </>
      )}
      <RulesSheet open={editing} onClose={() => setEditing(false)} account={account} today={today} />
      <TradeSheet open={logging} onClose={() => setLogging(false)} lists={lists} kind={prop ? "live" : mode} account={account} onCreated={(id) => router.push(`/track/trading/${id}`)} />
    </div>
  );
}

/** The one big thing: what can still be lost before a rule breaks, on the ladder from the target down to the floor. */
function Hero({ prop, onLog, onEdit }: { prop: PropAccount; onLog: () => void; onEdit: () => void }) {
  const { status, currency, today, unfinished, nextPayout } = prop;
  const { left, rule } = roomToday(status);
  const money = (minor: number) => shortMoney(minor, currency);
  const figure = money(left);
  const over = status.broken !== null || status.reached;
  return (
    <section aria-label="Left to lose today" className="glass side-wash overflow-hidden rounded-hero desk:grid desk:grid-cols-[minmax(300px,1fr)_minmax(0,2fr)] desk:items-center">
      <div className="flex flex-col gap-3.5 p-5 pb-3 desk:self-start desk:p-6 desk:pb-0">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2">
          <h2 className="eyebrow">Left to lose today</h2>
          {over ? <StateBadge status={status} /> : <Badge tone="good">On track</Badge>}
        </div>
        <div>
          <p className={`mono whitespace-nowrap font-medium leading-none tracking-[-0.04em] ${figure.length > 8 ? "text-[2.75rem]" : "text-[3.75rem]"} ${left === 0 ? "text-danger" : ""}`}>{figure}</p>
          <p className="mt-2 text-sm text-ink-2">to the {rule === "drawdown" ? "drawdown floor" : "daily limit"} · today <span className="mono">{formatPnl(status.today, currency).replace(/\.00$/, "")}</span></p>
        </div>
        {status.broken && <p className="flex items-center gap-2 text-sm text-danger"><CircleAlert aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0" />The {RULE_LABELS[status.broken.rule]} was broken {status.broken.day === today ? "today" : `on ${shortDate(status.broken.day)}`}.</p>}
      </div>
      <div className="desk:col-start-2 desk:row-span-2 desk:row-start-1"><Ladder account={chartedReal(prop)} /></div>
      <div className="flex flex-col gap-3.5 p-5 pt-0 desk:self-end desk:p-6 desk:pt-3.5">
        <Rates
          rates={[
            { label: "Balance", figure: money(Math.round(status.balance / 100) * 100) },
            { label: "Days", note: "traded", figure: status.daysTraded },
            { label: "Payout", note: nextPayout ? "next" : undefined, figure: nextPayout ? dayMonth(nextPayout) : "–" },
          ]}
        />
        {unfinished > 0 && <LeftOut><span className="mono">{unfinished}</span> {unfinished === 1 ? "trade" : "trades"} without a result, not counted</LeftOut>}
        {/* Broken or made, there's nothing more to trade here: what may change now is the rules. */}
        {over ? <Button variant="quiet" onClick={onEdit}>Edit the rules</Button> : <Button onClick={onLog}>Log a trade</Button>}
      </div>
    </section>
  );
}

export function RuleRow({ name, figure, meter, children }: { name: string; figure: ReactNode; meter: ReactNode; children: ReactNode }) {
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
          <RuleRow name="Profit target" figure={`${money(profit)} of ${money(target.goal)}`} meter={<LevelBar part={target.part} label={`${Math.floor(target.part * 100)}% of the profit target`} />}>
            {target.left > 0 ? <>{mono(target.left)} to go</> : "Reached"}
          </RuleRow>
        )}
        {daily && (
          <RuleRow name="Daily loss limit" figure={`${money(daily.left)} left`} meter={<LevelBar part={daily.left / daily.limit} label={`${money(daily.left)} left of ${money(daily.limit)}`} />}>
            {mono(daily.limit)} a day
          </RuleRow>
        )}
        <RuleRow name="Drawdown" figure={`${money(drawdown.left)} left`} meter={<LevelBar part={drawdown.left / rules.drawdownMinor} label={`${money(drawdown.left)} left to the floor`} />}>
          Floor at {mono(drawdown.floor)}, {FLOOR_WORDS[rules.drawdownKind]}
        </RuleRow>
        {consistency && (
          <RuleRow
            name="Best day"
            figure={consistency.share === null ? "–" : `${consistency.share}%`}
            meter={<LevelBar part={(consistency.share ?? 0) / 100} mark={consistency.limit / 100} label={`Best day ${consistency.share ?? 0}% of the profit, ${consistency.limit}% at most`} />}
          >
            <span className="mono">{consistency.limit}%</span> of the profit at most.{" "}
            {consistency.best && !consistency.kept && consistency.profitNeeded !== null && <>{shortDate(consistency.best.day)} made {mono(consistency.best.net)}: evens out at {mono(consistency.profitNeeded)} profit.</>}
          </RuleRow>
        )}
      </ul>
    </Section>
  );
}
