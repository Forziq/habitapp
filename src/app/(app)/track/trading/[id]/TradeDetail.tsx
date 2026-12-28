"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useOptimistic, useState, type ReactNode } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { AfterWrapUp, MoneyToggle, useCalm } from "@/components/Calm";
import { Card } from "@/components/Card";
import { chipClass } from "@/components/Chip";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Menu } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { SegmentedControl } from "@/components/SegmentedControl";
import { TickMark } from "@/components/Tick";
import { useToast } from "@/components/Toast";
import { capitalise, fullDate, longDate } from "@/lib/dates";
import { sizeWords } from "@/lib/candles";
import { formatPips } from "@/lib/forex";
import { autoRuleWhy, DETAIL_LABELS, formatR, journalPath, KIND_LABELS, SIDE_LABELS, sideOf, tradeName, type RuleResult } from "@/lib/trading";
import { isPlannedLoss, rulesKept, type SizeNote } from "@/lib/trading-calm";
import { addComment, deleteTrade, screenshotUploadUrl, updateTrade } from "@/server/actions/trading";
import type { TradeCandles } from "@/server/services/candles";
import type { PlanView } from "@/server/services/trade-plans";
import type { TradeView, TradingLists } from "@/server/services/trading";
import { Candles, candlesFor } from "../charts/Candles";
import { LevelTile } from "../charts/marks";
import { FillsChart, PriceLevels } from "../charts/OneTrade";
import { CoachSection } from "../Coach";
import { MakeLesson } from "../../../brain/NoteSheet";
import { CommentsCard } from "../Comments";
import { PickSetup } from "../PickSetup";
import { PlanFacts, PlanWords } from "../PlanFacts";
import { HeldThrough, PlanBadge, NOT_COUNTED } from "../rows";
import { ScreenshotsCard } from "../Screenshots";
import { Fills, OldReflection, SolanaNumbers, SolanaRates, SolanaResult } from "../Solana";
import { Fact, NetFigure, SizeLine } from "../shared";
import { ChipGroup, TradeSheet } from "../TradeForm";

type Props = { today: string; now: number; trade: TradeView; /** It risked more than usual. */ sizeNote: SizeNote | null; /** Null: no candles for it. */ market: TradeCandles | null; lists: TradingLists; /** What belongs with it in Brain and elsewhere. */ linked: ReactNode };

/** What was saved on the plan and on the trade together, in the order it was added. */
function together<T extends { id: number }>(own: T[], planned: T[] = []): (T & { fromPlan?: boolean })[] {
  return [...planned.map((item) => ({ ...item, fromPlan: true })), ...own].sort((a, b) => a.id - b.id);
}

/** One trade: its numbers, screenshots, Egor's notes, and Claude's review kept apart from them. */
export function TradeDetail({ today, now, trade, sizeNote, market, lists, linked }: Props) {
  const { calm, hidden, locked } = useCalm();
  const planned = calm.plannedLoss && isPlannedLoss({ ...trade, rules: rulesKept(trade.rules.length === 0 ? null : trade.rules.filter(({ result }) => result === "broken").map(({ name }) => name)) });
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  // An old backtest isn't in the journal's last 30 days, so back goes to the backtests.
  const journal = trade.kind === "backtest" ? "/track/trading?kind=backtest" : journalPath(sideOf(trade.source));

  // Without its details nobody knows yet whether it was closed.
  const open = trade.open && trade.missing.length === 0;
  const read = (...fields: string[]) => fields.some((field) => trade.fromScreenshot.includes(field));

  async function remove() {
    setRemoving(false);
    const result = await deleteTrade(trade.id);
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast("Trade removed");
    router.push(journal);
  }

  const numbers = trade.solana ? (
    <><Fills fills={trade.solana.fills} /><SolanaNumbers trade={trade} solana={trade.solana} /><OldReflection reflection={trade.solana.reflection} /></>
  ) : (
    <Section label="Numbers" className="max-desk:order-4">
      <Card className="p-5 desk:p-6">
        <dl className="grid grid-cols-3 gap-x-3 gap-y-4">
          <Fact label="Entry" read={read("entryPrice")}><span className="mono">{trade.entryPrice ?? "–"}</span></Fact>
          <Fact label="Stop" read={read("stopPrice")}><span className="mono">{trade.stopPrice ?? "–"}</span></Fact>
          <Fact label="Exit" read={read("exitPrice")}>{open ? "Open" : locked && trade.exitPrice ? "Saved" : <span className="mono">{trade.exitPrice ?? "–"}</span>}</Fact>
          <Fact label="Target" read={read("targetPrice")}><span className="mono">{trade.targetPrice ?? "–"}</span></Fact>
          <Fact label="Size" read={read("size")}><span className="mono">{trade.size ?? "–"}</span>{trade.size && trade.source === "forex" && " lots"}</Fact>
          <Fact label="Fees">{locked ? "Saved" : <span className="mono">{trade.fees}</span>}</Fact>
          <Fact label="In" read={read("entryAt")}><span className="mono">{trade.entryTime ?? "–"}</span></Fact>
          <Fact label="Out" read={read("exitAt")}><span className="mono">{trade.exitTime ?? "–"}</span></Fact>
          <Fact label="Account">{trade.account ? <Link href={`/track/trading/account/${trade.account.id}`} className="-my-3 inline-flex min-h-11 min-w-11 items-center text-accent underline">{trade.account.name}</Link> : "–"}</Fact>
          {(trade.wantsRange || trade.worstPrice || trade.bestPrice) && (
            <>
              <Fact label="Worst" read={read("worstPrice")}><span className="mono">{trade.worstPrice ?? "–"}</span></Fact>
              <Fact label="Best" read={read("bestPrice")}><span className="mono">{trade.bestPrice ?? "–"}</span></Fact>
            </>
          )}
          {trade.pips && (
            <>
              {!locked && <Fact label="Pips"><span className="mono">{trade.pips.result === null ? "–" : formatPips(trade.pips.result)}</span></Fact>}
              <Fact label="Risk"><span className="mono">{trade.pips.risk === null ? "–" : `${trade.pips.risk.toFixed(1)} pips`}</span></Fact>
              <Fact label="Reward"><span className="mono">{trade.pips.target === null ? "–" : `${trade.pips.target.toFixed(1)} pips`}</span></Fact>
            </>
          )}
          <Fact label="Setup" read={read("setup")}>{trade.setup?.name ?? "–"}</Fact>
          {read("instrument", "direction") && <Fact label="Instrument" read>{tradeName(trade, "–")}</Fact>}
        </dl>
      </Card>
    </Section>
  );

  return (
    <div className="flex flex-col gap-5.5 desk:gap-6">
      <PageHeader
        title={tradeName(trade, "Trade")}
        back={{ href: journal, label: trade.kind === "backtest" ? "Backtests" : SIDE_LABELS[sideOf(trade.source)] }}
        subtitle={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {trade.solana && open && <Badge tone="dashed">Still open</Badge>}
            {trade.kind !== "live" && <Badge tone="dashed">{KIND_LABELS[trade.kind]}</Badge>}
            {trade.notCounted && <Badge tone="dashed">Not counted, {NOT_COUNTED[trade.notCounted]}</Badge>}
            <span>{trade.day.slice(0, 4) === today.slice(0, 4) ? longDate(trade.day) : fullDate(trade.day)}{trade.entryTime && <> · <span className="mono">{trade.entryTime}</span></>}</span>
          </span>
        }
        actions={
          <>
            <IconButton label="Edit trade" onClick={() => setEditing(true)} icon={<Pencil aria-hidden strokeWidth={1.8} className="size-4.5" />} />
            <Menu label="More" items={[{ label: "Remove trade", icon: Trash2, tone: "danger", onSelect: () => setRemoving(true) }]} />
          </>
        }
      />

      {trade.missing.length > 0 && (
        <Card as="section" aria-label="Needs details" className="flex flex-col gap-4 bg-warn-soft! p-5">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-title">Needs details</h2>
            <span className="figure-md">{trade.missing.length}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {trade.missing.map((detail) => (
              <button key={detail} type="button" onClick={() => setEditing(true)} className={chipClass(false)}>
                {capitalise(DETAIL_LABELS[detail])}
                <Plus aria-hidden strokeWidth={1.8} className="size-4" />
              </button>
            ))}
          </div>
          <p className="text-small text-ink-2">It joins the stats once they&apos;re filled in.</p>
        </Card>
      )}

      <section aria-label="Result" className={`glass side-wash overflow-hidden rounded-hero desk:grid desk:grid-cols-[minmax(300px,1fr)_minmax(0,2fr)] desk:items-center ${trade.kind === "live" ? "" : "border-[1.5px]! border-dashed! border-ink-3!"}`}>
        <div className="flex flex-col gap-3 p-5 pb-3 desk:p-6">
          {trade.solana ? <SolanaResult trade={trade} solana={trade.solana} now={now} /> : (
            <div>
              {trade.netMinor === null ? (
                <p className="text-[2.25rem] font-semibold leading-tight tracking-[-0.02em]">{open ? "Still open" : "No P&L"}</p>
              ) : locked ? (
                <AfterWrapUp className="-my-2 text-base!" />
              ) : (
                <NetFigure minor={trade.netMinor} currency={trade.currency} r={trade.r} className={`leading-none! ${planned ? "text-ink!" : ""}`} />
              )}
              <p className="mt-2 flex flex-wrap gap-x-1.5 text-sm text-ink-2">
                {[
                  trade.r !== null && !locked && !(hidden && trade.netMinor !== null) && <span key="r" className="mono">{formatR(trade.r)}</span>,
                  trade.pips?.result != null && !locked && <span key="pips" className="mono">{formatPips(trade.pips.result)}</span>,
                  trade.netMinor !== null && !hidden && <span key="fees">after <span className="mono">{trade.fees} {trade.currency}</span> fees</span>,
                ].filter(Boolean).flatMap((part, i) => (i === 0 ? [part] : [<span key={`dot-${i}`}>·</span>, part]))}
              </p>
            </div>
          )}
          {planned && <p className="flex flex-wrap items-center gap-2 text-sm text-ink-2"><Badge>Planned loss</Badge>Kept the rules and the stop</p>}
          {sizeNote && <SizeLine note={sizeNote} />}
          {trade.takeAgain && <p className="flex flex-wrap items-center gap-2 text-sm text-ink-2"><Badge>Looking back</Badge>{trade.takeAgain === "yes" ? "You’d take it again" : "You’d leave it"}</p>}
          {trade.netMinor !== null && <MoneyToggle className="-my-2 -ml-3.5 self-start" />}
          {trade.heldNews.length > 0 && <div><HeldThrough news={trade.heldNews} /></div>}
          {read("pnl") && <span><Badge tone="accent">From screenshot</Badge></span>}
          {trade.pnlAuto && <p className="text-small text-ink-2">Worked out from the prices. Edit the trade to type your broker&apos;s figure.</p>}
        </div>
        {trade.solana ? <FillsChart solana={trade.solana} /> : <Market trade={trade} market={market} />}
        {trade.solana && <div className="px-5 pb-5 desk:hidden"><SolanaRates trade={trade} solana={trade.solana} now={now} /></div>}
        {trade.lesson && (
          <div className="border-t border-line px-5 pb-2 pt-4 desk:col-span-2 desk:px-6">
            <p className="wrap-anywhere"><span className="eyebrow mb-1 block">Lesson</span>{trade.lesson}</p>
            <MakeLesson words={trade.lesson} source={{ type: "trade", id: trade.id }} className="-ml-3.5" />
          </div>
        )}
      </section>

      <div className="flex flex-col gap-5.5 desk:grid desk:grid-cols-2 desk:items-start desk:gap-6">
        <div className="min-w-0 max-desk:order-2 desk:col-span-2"><CoachSection across job={{ type: "review_trade", targetId: trade.id }} review={{ ...trade, earlier: trade.claude }} today={today} waiting="No review yet." /></div>
        <div className="flex min-w-0 flex-col gap-6 max-desk:contents">
          {trade.plan && <PlanBehind plan={trade.plan} />}
          <ScreenshotsCard shots={together(trade.screenshots, trade.plan?.screenshots)} link={() => screenshotUploadUrl(trade.id)} className={trade.solana ? "max-desk:order-5" : "max-desk:order-3"} />
          {numbers}
        </div>
        <div className="flex min-w-0 flex-col gap-6 max-desk:contents">
          <Marks trade={trade} lists={lists} onSetup={() => setEditing(true)} />
          <div className="max-desk:order-8"><CommentsCard source={{ type: "trade", id: trade.id }} comments={together(trade.comments, trade.plan?.comments)} onAdd={(body) => addComment(trade.id, body)} /></div>
          <div className="max-desk:order-9">{linked}</div>
        </div>
      </div>

      <TradeSheet open={editing} onClose={() => setEditing(false)} lists={lists} kind={trade.kind} trade={trade} />
      <ConfirmSheet open={removing} title="Remove this trade?" message={trade.solana ? "It leaves the journal and the stats. You can put it back in Settings, under Solana wallet." : "It leaves the journal and the stats."} confirmLabel="Remove" onConfirm={remove} onCancel={() => setRemoving(false)} />
    </div>
  );
}

/** The candles it was taken on, or what was planned beside what came of it. Candles show how it ended, so they wait for the wrap-up. */
function Market({ trade, market }: { trade: TradeView; market: TradeCandles | null }) {
  const { locked } = useCalm();
  const [view, setView] = useState<"candles" | "levels">("candles");
  const chart = locked ? null : candlesFor(trade, market);
  if (!chart) return <PriceLevels trade={trade} />;
  return (
    <div className="flex min-w-0 flex-col gap-2 desk:py-4">
      <div className="flex items-center justify-between gap-3 px-5 desk:px-0 desk:pr-6">
        <p className="text-small text-ink-2">{view === "candles" ? <><span className="mono">{sizeWords(chart.minutes)}</span> candles</> : "Planned and real"}</p>
        <SegmentedControl small name="market-view" legend="Chart" hideLegend options={[{ value: "candles", label: "Candles" }, { value: "levels", label: "Levels" }]} value={view} onChange={setView} className="w-44" />
      </div>
      {view === "candles" ? <Candles chart={chart} trade={trade} /> : <PriceLevels trade={trade} />}
    </div>
  );
}

/** The planned trade this one came from: why, and what was meant to happen. Its screenshots and comments are among the trade's own. */
function PlanBehind({ plan }: { plan: PlanView }) {
  return (
    <Section label="The plan" title="The plan behind it" className="max-desk:order-1">
      <ListGroup label="The plan">
        <ListRow
          href={`/track/trading/plan/${plan.id}`}
          chevron={false}
          leading={<LevelTile direction={plan.direction} plan />}
          title={[tradeName(plan, "Planned trade"), plan.setup?.name].filter(Boolean).join(", ")}
          subtitle="Open the plan"
          after={<PlanBadge status={plan.status} />}
        />
      </ListGroup>
      <Card className="flex flex-col gap-4 p-5">
        {(plan.belief || plan.cancelIf) && <PlanWords plan={plan} quiet />}
        <PlanFacts plan={plan} />
      </Card>
    </Section>
  );
}

const setupPath = ({ setup, source }: Pick<TradeView, "setup" | "source">) => `/track/trading/setup/${setup!.id}?side=${sideOf(source)}`;

/** What its setup asks for. Ticking one marks the rest as missing, until they're ticked too. */
function Conditions({ trade, setup }: { trade: TradeView; setup: NonNullable<TradeView["setup"]> }) {
  const toast = useToast();
  const [conditions, setConditions] = useOptimistic(trade.conditions);
  const there = conditions.filter((one) => one.met).length;
  const checked = conditions.some((one) => one.met !== null);

  function save(met: string[] | null) {
    startTransition(async () => {
      setConditions((all) => all.map((one) => ({ ...one, met: met && met.includes(one.text) })));
      const result = await updateTrade({ id: trade.id, conditions: met });
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  if (conditions.length === 0) {
    return (
      <Section label="Conditions" className="max-desk:order-5">
        <Card className="flex flex-wrap items-center justify-between gap-x-4 px-5 py-2">
          <p className="py-2 text-sm text-ink-2">“{setup.name}” has no conditions yet</p>
          <Button variant="ghost" size="small" href={setupPath(trade)} className="-mr-3">Add them</Button>
        </Card>
      </Section>
    );
  }
  return (
    <Section label="Conditions" aside={checked ? <span><span className="mono">{there}</span> of <span className="mono">{conditions.length}</span> there</span> : "Not checked"} className="max-desk:order-5">
      <Card className="flex flex-col px-5 py-1">
        <ul aria-label={`What “${setup.name}” asks for`} className="divide-y divide-line">
          {conditions.map(({ id, text, met }) => (
            <li key={id}>
              <button type="button" role="checkbox" aria-checked={met === true} onClick={() => save(conditions.filter((one) => (one.id === id ? !met : one.met)).map((one) => one.text))} className="flex min-h-14 w-full items-center gap-3 py-2 text-left -outline-offset-2">
                <TickMark done={met === true} />
                <span className="min-w-0 flex-1 wrap-anywhere">{text}</span>
                {met === false && <Badge tone="warn">Missing</Badge>}
              </button>
            </li>
          ))}
        </ul>
        {checked ? (
          <Button variant="ghost" size="small" onClick={() => save(null)} className="-ml-3 mb-1 self-start">Not checked after all</Button>
        ) : (
          <Button variant="ghost" size="small" onClick={() => save([])} className="-ml-3 mb-1 self-start">None were there</Button>
        )}
      </Card>
    </Section>
  );
}

type RuleChoice = RuleResult | "none";

/** Tags, emotions and rules save as they're tapped. */
function Marks({ trade, lists, onSetup }: { trade: TradeView; lists: TradingLists; onSetup: () => void }) {
  const toast = useToast();
  const [marks, setMarks] = useOptimistic(
    { tags: trade.tags.map((t) => t.name), emotions: trade.emotions.map((e) => e.name), rules: trade.rules.filter((rule) => !rule.auto).map(({ name, result }) => ({ rule: name, result })) },
    (state, patch: Partial<{ tags: string[]; emotions: string[]; rules: { rule: string; result: RuleResult }[] }>) => ({ ...state, ...patch }),
  );
  const withUsed = (options: string[], used: string[]) => [...options, ...used.filter((name) => !options.includes(name))];
  const flip = (all: string[], name: string) => (all.includes(name) ? all.filter((n) => n !== name) : [...all, name]);

  function save(patch: Parameters<typeof setMarks>[0]) {
    startTransition(async () => {
      setMarks(patch);
      const result = await updateTrade({ id: trade.id, ...patch });
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  function markRule(rule: string, choice: RuleChoice) {
    const rest = marks.rules.filter((mark) => mark.rule !== rule);
    save({ rules: choice === "none" ? rest : [...rest, { rule, result: choice }] });
  }

  const tagNames = (polarity: "mistake" | "positive") => lists.tags.filter((tag) => tag.polarity === polarity).map((tag) => tag.name);
  const usedTags = (polarity: "mistake" | "positive") => trade.tags.filter((tag) => tag.polarity === polarity).map((tag) => tag.name);
  const byHand = <T extends { auto: boolean }>(rules: T[]) => rules.filter((rule) => !rule.auto);
  const ruleNames = withUsed(byHand(lists.rules).map((rule) => rule.name), byHand(trade.rules).map((rule) => rule.name));
  const marked = trade.rules.filter((rule) => rule.auto);
  const autoRules = withUsed(lists.rules.filter((rule) => rule.auto).map((rule) => rule.name), marked.map((rule) => rule.name)).map((name) => ({ name, result: marked.find((rule) => rule.name === name)?.result ?? null }));
  const broken = [...marks.rules, ...marked].filter((mark) => mark.result === "broken").length;
  return (
    <>
      {trade.setup ? <Conditions trade={trade} setup={trade.setup} /> : !trade.solana && <PickSetup setups={lists.setups} onPick={(setup) => updateTrade({ id: trade.id, setup })} className="max-desk:order-5" />}
      <Section label="Rules" aside={broken > 0 && <Badge tone="danger">{broken} broken</Badge>} className="max-desk:order-5">
        <Card className="flex flex-col divide-y divide-line px-5 py-1">
          {autoRules.map(({ name, result }) => (
            <div key={name} className="flex min-h-14 items-center gap-3 py-3">
              <span className="min-w-0 flex-1">
                <span className="block font-medium wrap-anywhere">{name}</span>
                <span className="text-small block text-ink-2">{autoRuleWhy(trade, result)}</span>
              </span>
              {result === null ? <Badge tone="dashed">Not checked</Badge> : <Badge tone={result === "followed" ? "good" : "danger"}>{result === "followed" ? "Followed" : "Broken"}</Badge>}
            </div>
          ))}
          {ruleNames.length + autoRules.length === 0 ? (
            <p className="py-4 text-sm text-ink-2">Add your rules under {trade.solana ? "Tags and rules" : "Accounts, instruments and rules"} to mark them here.</p>
          ) : (
            ruleNames.map((rule) => (
              <div key={rule} className="py-4">
                <p aria-hidden className="mb-2 font-medium wrap-anywhere">{rule}</p>
                <SegmentedControl<RuleChoice>
                  name={`rule-${rule}`}
                  legend={rule}
                  hideLegend
                  options={[{ value: "none", label: "Not checked" }, { value: "followed", label: "Followed" }, { value: "broken", label: "Broken" }]}
                  value={marks.rules.find((mark) => mark.rule === rule)?.result ?? "none"}
                  onChange={(choice) => markRule(rule, choice)}
                />
              </div>
            ))
          )}
        </Card>
      </Section>
      <Section label="Tags" className="max-desk:order-6">
        <Card className="flex flex-col gap-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <span className="text-field-label">Setup</span>
            {trade.setup ? <Link href={setupPath(trade)} className="-my-3 inline-flex min-h-11 items-center text-right text-accent underline wrap-anywhere">{trade.setup.name}</Link> : <Button variant="ghost" size="small" onClick={onSetup} className="-my-3 -mr-3">Add a setup</Button>}
          </div>
          <ChipGroup legend="Mistakes" options={withUsed(tagNames("mistake"), usedTags("mistake"))} selected={marks.tags} onToggle={(name) => save({ tags: flip(marks.tags, name) })} />
          <ChipGroup legend="Done well" options={withUsed(tagNames("positive"), usedTags("positive"))} selected={marks.tags} onToggle={(name) => save({ tags: flip(marks.tags, name) })} />
          <ChipGroup legend="Emotions" options={withUsed(lists.emotions.map((e) => e.name), trade.emotions.map((e) => e.name))} selected={marks.emotions} onToggle={(name) => save({ emotions: flip(marks.emotions, name) })} />
        </Card>
      </Section>
    </>
  );
}
