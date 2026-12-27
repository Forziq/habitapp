"use client";

import { ChartCandlestick, CircleAlert, CircleCheck, Copy, Hourglass, Pencil, Square } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { AfterWrapUp, LockedLine, MoneyToggle, useCalm } from "@/components/Calm";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { EmptyState } from "@/components/EmptyState";
import { ListGroup } from "@/components/ListGroup";
import { Menu, type MenuItem } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { capitalise, instantParts, relativeDay, shortDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import type { StageRules } from "@/lib/practice-rules";
import { lossesLeft, type FeeKind } from "@/lib/prop-engine";
import { blockerText, RULE_LABELS, shortMoney } from "@/lib/prop-firm";
import { formatPnl, SIDE_LABELS } from "@/lib/trading";
import { startPractice, stopPractice } from "@/server/actions/trading";
import type { AccountViewData } from "@/server/queries";
import type { AttemptList, AttemptView, PracticeAccount } from "@/server/services/practice";
import { AttemptBadge } from "../../AttemptBadge";
import { Ladder, LevelBar, ProfitAndFloor } from "../../charts/Account";
import { TradeListRow } from "../../rows";
import { LeftOut, Rates } from "../../shared";
import { TradeSheet } from "../../TradeForm";
import { LockedHero, LockedRule, RuleRow } from "./AccountScreen";
import { CopySheet } from "./CopySheet";
import { PayoutSheet } from "./PayoutSheet";
import { PracticeRulesSheet } from "./PracticeRulesSheet";

type Props = AccountViewData & { practice: { account: PracticeAccount; history: AttemptList } };

const days = (count: number) => `${count} ${count === 1 ? "day" : "days"}`;
const FLOOR_WORDS: Record<StageRules["maxLoss"]["floor"], string> = { fixed: "and it stays there", end_of_day: "moves when the day ends", every_high: "moves with every new high" };

/** A firm's rules played with paper trades: what can still be lost, every rule, and what each attempt came to. */
export function PracticeScreen({ practice: { account, history }, trades, lists, now }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState<"rules" | "log" | "payout" | "copy" | "stop" | null>(null);
  const [working, setWorking] = useState(false);
  const { attempt, currency } = account;
  const { locked } = useCalm();
  const { status } = attempt.stage;
  const close = () => setOpen(null);

  async function start(what: "attempt" | "next_stage") {
    setWorking(true);
    const result = await startPractice(account.id, what);
    setWorking(false);
    if (!result.ok) return toast(result.error, { tone: "error" });
    pressField();
    toast(what === "attempt" ? "New attempt started" : `${account.next?.name ?? "Next stage"} started`);
  }

  async function stop() {
    close();
    const result = await stopPractice(account.id);
    toast(result.ok ? "Attempt stopped" : result.error, result.ok ? undefined : { tone: "error" });
  }

  const more: MenuItem[] = [
    { label: "Edit the rules", icon: Pencil, onSelect: () => setOpen("rules") },
    { label: "Copy to a real account", icon: Copy, onSelect: () => setOpen("copy") },
    ...(attempt.endedAt === null ? [{ label: "Stop this attempt", icon: Square, tone: "danger" as const, onSelect: () => setOpen("stop") }] : []),
  ];

  return (
    <div className="flex flex-col gap-5.5 desk:gap-6">
      <PageHeader
        title={account.name}
        back={{ href: "/track/trading", label: SIDE_LABELS.futures_forex }}
        subtitle={<span className="flex flex-wrap items-center gap-x-2 gap-y-1"><Badge tone="dashed">Practice</Badge><span>{account.firm} · {attempt.stage.name.toLowerCase()} · attempt <span className="mono">{attempt.number}</span></span></span>}
        actions={<Menu label="More" items={more} />}
      />
      <Hero account={account} now={now} working={working} onLog={() => setOpen("log")} onStart={start} />
      <div className="flex flex-col gap-5.5 desk:grid desk:grid-cols-2 desk:items-start desk:gap-6">
        <div className="flex min-w-0 flex-col gap-5.5 desk:gap-6">
          {account.payout && !locked && <Payout account={account} onOpen={() => setOpen("payout")} />}
          <Rules account={account} />
        </div>
        <div className="flex min-w-0 flex-col gap-5.5 desk:gap-6">
          {!locked && status.days.length > 1 && <Section label="Profit and floor"><div className="glass overflow-hidden rounded-panel py-4"><ProfitAndFloor account={charted(account)} days={status.days} /></div></Section>}
          <Section label="Latest trades" aside={trades.length > 0 && <MoneyToggle className="on-field -my-3 -mr-3" />}>
            {trades.length > 0 ? (
              <ListGroup label="Latest trades">{trades.map((trade) => <TradeListRow key={trade.id} trade={trade} showDay hideKind />)}</ListGroup>
            ) : (
              <EmptyState icon={ChartCandlestick} title="No trades in this account yet" className="py-6" />
            )}
          </Section>
          {locked ? <Section label="Attempts"><div className="glass rounded-panel px-5"><LockedLine title="Fees, payouts and past attempts" /></div></Section> : <Attempts history={history} currency={currency} />}
        </div>
      </div>
      <PracticeRulesSheet open={open === "rules"} onClose={close} account={account} />
      <TradeSheet open={open === "log"} onClose={close} lists={lists} kind="paper" account={account} onCreated={(id) => router.push(`/track/trading/${id}`)} />
      <PayoutSheet open={open === "payout"} onClose={close} account={account} />
      <CopySheet open={open === "copy"} onClose={close} account={account} accounts={lists.accounts} />
      <ConfirmSheet open={open === "stop"} title="Stop this attempt?" message="Its trades stay in the journal. You can start again afterwards." confirmLabel="Stop it" onConfirm={stop} onCancel={close} />
    </div>
  );
}

const charted = ({ attempt, stage, currency }: PracticeAccount) => ({ status: attempt.stage.status, currency, start: stage.start, firstFloor: stage.start - stage.maxLoss.limit });

/** "today at 23:00", in Dublin. */
function when(iso: string, now: number): ReactNode {
  const { date, time } = instantParts(iso);
  return <>{relativeDay(date, instantParts(new Date(now).toISOString()).date).toLowerCase()} at <span className="mono">{time}</span></>;
}

/** The one big thing: what can still be lost, on the ladder. When it's over: what ended it, and what comes next. */
function Hero({ account, now, working, onLog, onStart }: { account: PracticeAccount; now: number; working: boolean; onLog: () => void; onStart: (what: "attempt" | "next_stage") => void }) {
  const { attempt, room, currency, stops, unfinished, again, next, pausedUntil } = account;
  const { state } = attempt;
  const { status } = attempt.stage;
  const money = (minor: number) => shortMoney(minor, currency);
  const over = attempt.endedAt !== null;
  const figure = money(room.left);
  const { locked } = useCalm();
  const pause = status.pause && !over && (
    <p className="flex items-start gap-2 text-sm text-warn"><Hourglass aria-hidden strokeWidth={1.8} className="mt-px size-4.5 shrink-0" /><span>The {RULE_LABELS[status.pause.rule]} was reached. Trading goes on {pausedUntil && when(pausedUntil, now)}.</span></p>
  );
  const open = unfinished > 0 && <LeftOut><span className="mono">{unfinished}</span> {unfinished === 1 ? "trade" : "trades"} without a result, not counted</LeftOut>;
  if (locked && state === "passed") {
    // That it's passed is a result too. All he needs to know now is that no more trades count here.
    return (
      <section aria-label="This attempt" className="glass side-wash flex flex-col gap-3.5 rounded-hero border-[1.5px]! border-dashed! border-ink-3! p-5 desk:p-6">
        <p className="text-title">No more trades count in this stage</p>
        <AfterWrapUp />
      </section>
    );
  }
  if (locked) {
    return (
      <LockedHero dashed badge={<AttemptBadge state={state} />} stops={stops} left={room.left} limit={room.rule === "drawdown" ? account.stage.maxLoss.limit : (status.daily?.limit ?? 0)} days={status.daysTraded}>
        {pause}
        {attempt.ended && <Ending attempt={attempt} currency={currency} />}
        {open}
        {over ? <Button working={working} onClick={() => onStart("attempt")}>Start again</Button> : <Button onClick={onLog}>Log a trade</Button>}
      </LockedHero>
    );
  }
  return (
    <section aria-label="Left to lose today" className="glass side-wash overflow-hidden rounded-hero border-[1.5px]! border-dashed! border-ink-3! desk:grid desk:grid-cols-[minmax(300px,1fr)_minmax(0,2fr)] desk:items-center">
      <div className="flex flex-col gap-3.5 p-5 pb-3 desk:self-start desk:p-6 desk:pb-0">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2">
          <h2 className="eyebrow">{state === "passed" ? "Profit made" : "Left to lose today"}</h2>
          <AttemptBadge state={state} />
        </div>
        <div>
          <p className={`mono whitespace-nowrap font-medium leading-none tracking-[-0.04em] ${figure.length > 8 ? "text-[2.75rem]" : "text-[3.75rem]"} ${state === "passed" ? "text-ok-text" : room.left === 0 && state === "failed" ? "text-danger" : ""}`}>{state === "passed" ? money(status.profit) : figure}</p>
          {state === "running" && <p className="mt-2 text-sm text-ink-2">to the {room.rule === "drawdown" ? "floor" : "daily limit"} · today <span className="mono">{formatPnl(status.today, currency).replace(/\.00$/, "")}</span></p>}
        </div>
        {pause}
        {state === "running" && stops && (
          <p className="text-sm">
            <span className="mono font-medium">{stops.today}</span> full {stops.today === 1 ? "loss" : "losses"} left{stops.today !== stops.floor && <> today, <span className="mono font-medium">{stops.floor}</span> to the floor</>}, at <span className="mono">{money(stops.risk)}</span> each
          </p>
        )}
      </div>
      <div className="desk:col-start-2 desk:row-span-2 desk:row-start-1"><Ladder account={charted(account)} /></div>
      <div className="flex flex-col gap-3.5 p-5 pt-0 desk:self-end desk:p-6 desk:pt-3.5">
        {attempt.ended ? (
          <Ending attempt={attempt} currency={currency} />
        ) : (
          <Rates rates={[{ label: "Balance", figure: money(Math.round(status.balance / 100) * 100) }, { label: "Days", note: "traded", figure: status.daysTraded }, { label: "Paid", note: "in fees", figure: money(attempt.paid) }]} />
        )}
        <Doubts account={account} />
        {open}
        {next ? (
          <Button working={working} onClick={() => onStart("next_stage")}>Start {next.name.toLowerCase()}</Button>
        ) : over ? (
          <Button working={working} onClick={() => onStart("attempt")}>Start again{again > 0 && <> · <span className="mono">{money(again)}</span></>}</Button>
        ) : (
          <Button onClick={onLog}>Log a trade</Button>
        )}
      </div>
    </section>
  );
}

/** Why it ended, in facts. */
function Ending({ attempt: { ended, paid, days: traded, startedAt, endedAt }, currency }: { attempt: AttemptView; currency: string }) {
  const { locked } = useCalm();
  if (!ended) return null;
  const facts: [string, ReactNode][] = [
    ["Rule", capitalise(RULE_LABELS[ended.rule])],
    ...(ended.trade ? [["Trade", <Link key="trade" href={`/track/trading/${ended.trade.id}`} className="inline-flex min-h-11 items-center font-medium text-accent underline">{ended.trade.name}</Link>] satisfies [string, ReactNode]] : []),
    ...(ended.over !== null && !locked ? [["Past it by", ended.over === 0 ? "Exactly on it" : <span key="over" className="mono">{formatMoney(ended.over, currency)}</span>] satisfies [string, ReactNode]] : []),
    ["When", <>{shortDate(ended.day)}{endedAt && ended.trade && <>, <span className="mono">{instantParts(endedAt).time}</span></>}{ended.openLoss && ", on open loss"}</>],
    ["Lasted", <>{days(traded)} traded, from {shortDate(instantParts(startedAt).date)}</>],
    ...(locked ? [] : [["Would have cost", <span key="cost" className="mono">{shortMoney(paid, currency)}</span>] satisfies [string, ReactNode]]),
  ];
  return (
    <dl aria-label="What ended it" className="divide-y divide-line border-t border-line">
      {facts.map(([name, value]) => (
        <div key={name} className="flex min-h-11 items-center justify-between gap-4 text-sm">
          <dt className="shrink-0 text-ink-2">{name}</dt>
          <dd className="text-right font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Where the firm could see it differently. */
function Doubts({ account: { attempt: { stage: { status, changed } } } }: { account: PracticeAccount }) {
  const { unseen, overlapped } = status;
  const lines = [
    unseen.length > 0 && <><span className="mono">{unseen.length}</span> {unseen.length === 1 ? "trade" : "trades"} without {unseen.length === 1 ? "its" : "their"} worst price: your firm could see this differently</>,
    overlapped && "Trades were open at the same time. Each is checked on its own",
    changed && "A trade changed after this was closed. The result stays as it was",
  ].filter(Boolean);
  return lines.map((line, i) => <p key={i} className="text-small flex items-start gap-2 text-ink-2"><CircleAlert aria-hidden strokeWidth={1.8} className="mt-px size-4 shrink-0" /><span>{line}</span></p>);
}

function Payout({ account: { payout, currency, attempt }, onOpen }: { account: PracticeAccount; onOpen: () => void }) {
  if (!payout) return null;
  const { most, blockers } = payout;
  return (
    <Section label="Payout">
      <div className="glass flex flex-col gap-3 rounded-panel p-5">
        <div className="flex items-baseline justify-between gap-3">
          <span className="font-medium">{most > 0 ? "You can take" : "Not yet"}</span>
          <span className="mono text-xl font-medium">{shortMoney(most, currency)}</span>
        </div>
        {blockers.map((one) => <p key={one.what} className="text-small text-ink-2">{blockerText(one, currency)}</p>)}
        {attempt.received > 0 && <p className="text-small text-ink-2">Paid out so far: <span className="mono">{shortMoney(attempt.received, currency)}</span></p>}
        {most > 0 && <Button variant="quiet" onClick={onOpen}>Take a practice payout</Button>}
      </div>
    </Section>
  );
}

/** Every rule with its bar, then those that are only a line. */
function Rules({ account: { attempt, stage, currency, rules, newer, stops } }: { account: PracticeAccount }) {
  const { status } = attempt.stage;
  const { target, daily, drawdown, consistency, winningDays, breaks, sizeNow, blockers, pause } = status;
  const { locked } = useCalm();
  const money = (minor: number) => shortMoney(minor, currency);
  /** An amount of the rules, or the part of the account it is. */
  const share = (minor: number) => (locked ? <><span className="mono">{Math.round((minor / stage.start) * 1000) / 10}%</span> of the account</> : mono(minor));
  const mono = (minor: number) => <span className="mono">{money(minor)}</span>;
  const warned = breaks.filter((one) => one.does === "warn");
  const plain = [
    stage.size && <>At most <span className="mono">{sizeNow}</span> {rules.market === "forex" ? "lots" : sizeNow === 1 ? "contract" : "contracts"} in a trade now</>,
    stage.stop && "Every trade needs a stop",
    stage.risk && <>At most {share(stage.risk.most)} at risk in a trade</>,
    stage.flatBy && <>Flat by <span className="mono">{stage.flatBy.time}</span>, {stage.flatBy.timeZone.split("/").at(-1)!.replaceAll("_", " ")} time</>,
    stage.overnight && "No holding overnight",
    stage.weekend && "No holding over the weekend",
    stage.shortest && <>At least <span className="mono">{stage.shortest.seconds}</span> seconds in a trade</>,
    stage.news && <>Nothing {stage.news.holding ? "open" : "opened or closed"} from <span className="mono">{stage.news.before}</span> min before to <span className="mono">{stage.news.after}</span> min after big news</>,
    stage.timeLimit && <>At most <span className="mono">{stage.timeLimit.days}</span> calendar days</>,
    stage.gap && <>At most <span className="mono">{stage.gap.days}</span> days without a trade</>,
  ].filter(Boolean);
  return (
    <Section label="Rules">
      <div className="glass overflow-hidden rounded-panel">
        <ul aria-label="Rules" className="divide-y divide-line">
          {target && !locked && (
            <RuleRow name="Profit target" figure={`${money(status.profit)} of ${money(target.goal)}`} meter={<LevelBar part={target.part} label={`${Math.floor(target.part * 100)}% of the profit target`} />}>
              {target.left > 0 ? <>{mono(target.left)} to go</> : blockers.length > 0 ? <>Made, but not passed yet: {blockers.map((one) => blockerText(one, currency)).join(". ").replace(/^./, (letter) => letter.toLowerCase())}</> : "Reached"}
            </RuleRow>
          )}
          {daily && locked && <LockedRule name="Daily loss limit" losses={stops && lossesLeft(daily.left, stops.risk)} part={daily.left / daily.limit}>{share(daily.limit)} a day{pause && ". Paused now"}</LockedRule>}
          {locked && <LockedRule name="Maximum loss" losses={stops && stops.floor} part={drawdown.left / stage.maxLoss.limit}>{share(stage.maxLoss.limit)}</LockedRule>}
          {daily && !locked && (
            <RuleRow name="Daily loss limit" figure={`${money(daily.left)} left`} meter={<LevelBar part={daily.left / daily.limit} label={`${money(daily.left)} left of ${money(daily.limit)}`} />}>
              {mono(daily.limit)} a day{stage.dailyLoss?.onBreak === "pause" ? ", then paused until the next one" : stage.dailyLoss?.onBreak === "warn" ? ", only a warning" : ", or it’s over"}{pause && ". Paused now"}
            </RuleRow>
          )}
          {!locked && <RuleRow name="Maximum loss" figure={`${money(drawdown.left)} left`} meter={<LevelBar part={drawdown.left / stage.maxLoss.limit} label={`${money(drawdown.left)} left to the floor`} />}>
            Floor at {mono(drawdown.floor)}, {status.payouts > 0 && stage.maxLoss.afterPayout !== null ? "and it stays there" : FLOOR_WORDS[stage.maxLoss.floor]}{stage.maxLoss.open && ". Open profit and loss counts"}
          </RuleRow>}
          {consistency && !locked && (
            <RuleRow name="Best day" figure={consistency.share === null ? "–" : `${consistency.share}%`} meter={<LevelBar part={(consistency.share ?? 0) / 100} mark={consistency.limit / 100} label={`Best day ${consistency.share ?? 0}% of the profit, ${consistency.limit}% at most`} />}>
              <span className="mono">{consistency.limit}%</span> of the profit at most
            </RuleRow>
          )}
          {stage.tradingDays !== null && (
            <RuleRow name="Trading days" figure={`${status.daysTraded} of ${stage.tradingDays}`} meter={<LevelBar part={status.daysTraded / stage.tradingDays} label={`${status.daysTraded} of ${stage.tradingDays} trading days`} />}>
              {status.daysTraded >= stage.tradingDays ? "Enough" : `${days(stage.tradingDays - status.daysTraded)} to go`}
            </RuleRow>
          )}
          {winningDays && !locked && (
            <RuleRow name="Winning days" figure={`${winningDays.done} of ${winningDays.count}`} meter={<LevelBar part={winningDays.done / winningDays.count} label={`${winningDays.done} of ${winningDays.count} winning days`} />}>
              {winningDays.profit > 1 ? <>A day counts from {mono(winningDays.profit)}</> : "Any profit counts"}
            </RuleRow>
          )}
        </ul>
        {locked && (target || consistency || winningDays) && <div className="border-t border-line px-5"><LockedLine title="Target and results" /></div>}
        {plain.length > 0 && <ul aria-label="Other rules" className="flex flex-col gap-2 border-t border-line px-5 py-4 text-sm">{plain.map((line, i) => <li key={i} className="flex gap-2"><CircleCheck aria-hidden strokeWidth={1.8} className="mt-px size-4.5 shrink-0 text-ink-3" /><span>{line}</span></li>)}</ul>}
        {warned.length > 0 && (
          <ul aria-label="Warnings" className="flex flex-col border-t border-line bg-warn-soft px-5 py-2 text-sm">
            {warned.map((one, i) => (
              <li key={i} className="flex min-h-11 items-center justify-between gap-3">
                <span className="flex items-center gap-2"><CircleAlert aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0 text-warn" />{capitalise(RULE_LABELS[one.rule])}, {shortDate(one.day)}</span>
                {one.tradeId !== null && <Link href={`/track/trading/${one.tradeId}`} className="inline-flex min-h-11 min-w-11 items-center justify-end font-medium text-accent underline">Trade</Link>}
              </li>
            ))}
          </ul>
        )}
        {rules.reminders.length > 0 && (
          <details className="group border-t border-line px-5">
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium">Rules the app can’t check ({rules.reminders.length})</summary>
            <ul className="flex list-disc flex-col gap-1.5 pb-4 pl-5 text-sm text-ink-2">{rules.reminders.map((line) => <li key={line}>{line}</li>)}</ul>
          </details>
        )}
        {newer && <p className="text-small border-t border-line px-5 py-3 text-ink-2">The rules were changed. The next attempt uses version <span className="mono">{newer.version}</span>.</p>}
      </div>
    </Section>
  );
}

const FEE_WORDS: Record<FeeKind, string> = { evaluation: "evaluation", reset: "reset", monthly: "first month", activation: "activation", refund: "refund" };

/** "evaluation $150, activation $130" */
function feeLine({ fees }: AttemptView, currency: string): string {
  const sums = new Map<FeeKind, { count: number; amount: number }>();
  for (const { kind, amount } of fees) sums.set(kind, { count: (sums.get(kind)?.count ?? 0) + 1, amount: (sums.get(kind)?.amount ?? 0) + amount });
  return [...sums].map(([kind, { count, amount }]) => `${count > 1 ? `${count} months` : FEE_WORDS[kind]} ${shortMoney(amount, currency)}`).join(", ");
}

/** What all of it would have come to. */
function Attempts({ history: { attempts, paid, received, passRate }, currency }: { history: AttemptList; currency: string }) {
  const money = (minor: number) => shortMoney(minor, currency);
  return (
    <Section label="Attempts">
      <div className="glass overflow-hidden rounded-panel">
        <div className="px-5 pb-1 pt-4 [&>dl]:border-t-0 [&>dl]:pt-0">
          <Rates rates={[{ label: "Fees paid", figure: money(paid) }, { label: "Payouts", figure: money(received) }, { label: "Difference", figure: formatPnl(received - paid, currency).replace(/\.00$/, "") }]} />
        </div>
        {passRate !== null && <p className="text-small px-5 pb-2 text-ink-2"><span className="mono">{passRate}%</span> of the finished attempts passed</p>}
        <ul aria-label="Attempts" className="divide-y divide-line border-t border-line">
          {attempts.map((one) => (
            <li key={one.id} className="flex items-start justify-between gap-3 px-5 py-3">
              <span className="min-w-0">
                <span className="block font-medium">Attempt <span className="mono">{one.number}</span></span>
                <span className="text-small block text-ink-2">
                  {shortDate(instantParts(one.startedAt).date)} · {days(one.days)}{one.ended ? ` · ${RULE_LABELS[one.ended.rule]}` : ` · ${one.stage.name.toLowerCase()}`}
                </span>
                {one.fees.length > 0 && <span className="text-small block text-ink-2">{capitalise(feeLine(one, currency))}</span>}
                {one.stages.some((stage) => stage.changed) && <span className="text-small block text-ink-2">A trade changed since. The result stays as it was</span>}
              </span>
              <AttemptBadge state={one.state} />
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}
