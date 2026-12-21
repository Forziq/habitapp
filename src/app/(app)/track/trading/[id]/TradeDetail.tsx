"use client";

import { useRouter } from "next/navigation";
import { startTransition, useOptimistic, useState } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card, SectionLabel } from "@/components/Card";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { PageHeader } from "@/components/PageHeader";
import { SegmentedControl } from "@/components/SegmentedControl";
import { useToast } from "@/components/Toast";
import { fullDate } from "@/lib/dates";
import { formatPips } from "@/lib/forex";
import { DETAIL_LABELS, KIND_LABELS, SOURCE_LABELS, tradeName, type RuleResult } from "@/lib/trading";
import { addComment, deleteTrade, screenshotUploadUrl, updateTrade } from "@/server/actions/trading";
import type { PlanView } from "@/server/services/trade-plans";
import type { TradeView, TradingLists } from "@/server/services/trading";
import { CoachSection } from "../Coach";
import { CommentsCard } from "../Comments";
import { PlanFacts } from "../PlanFacts";
import { ScreenshotsCard, ShotGrid } from "../Screenshots";
import { Fact, Pnl, RValue } from "../shared";
import { ChipGroup, TradeSheet } from "../TradeForm";

type Props = { trade: TradeView; lists: TradingLists };

/** One trade: its numbers, screenshots, Egor's notes, and Claude's review kept apart from them. */
export function TradeDetail({ trade, lists }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  // An old backtest isn't in the journal's last 30 days, so back goes to the backtests.
  const journal = trade.kind === "backtest" ? "/track/trading?kind=backtest" : "/track/trading";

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

  return (
    <div className="space-y-5 desk:max-w-3xl">
      <PageHeader
        title={tradeName(trade, "Trade")}
        back={{ href: journal, label: "Trading" }}
        subtitle={`${fullDate(trade.day)} · ${SOURCE_LABELS[trade.source]} · ${KIND_LABELS[trade.kind]}${trade.account ? ` · ${trade.account.name}` : ""}`}
      />

      <Card as="section" aria-label="Numbers" className="space-y-4 p-4">
        {trade.missing.length > 0 && (
          <div className="space-y-1">
            <Badge tone="warn">Needs details</Badge>
            <p className="text-small text-ink-2">Missing: {trade.missing.map((detail) => DETAIL_LABELS[detail]).join(", ")}. It isn&apos;t in the stats until they&apos;re filled in.</p>
          </div>
        )}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 desk:grid-cols-4">
          <Fact label="Net P&L" read={read("pnl")}><Pnl minor={trade.netMinor} currency={trade.currency} open={open} className="font-semibold" /></Fact>
          <Fact label="R"><RValue r={trade.r} /></Fact>
          <Fact label="Size" read={read("size")}><span className="mono">{trade.size ?? "–"}</span>{trade.size && trade.source === "forex" && " lots"}</Fact>
          <Fact label="Fees"><span className="mono">{trade.fees} {trade.currency}</span></Fact>
          <Fact label="Entry" read={read("entryPrice", "entryAt")}><span className="mono">{trade.entryPrice ?? "–"}</span> <span className="text-small text-ink-2">{trade.entryTime}</span></Fact>
          <Fact label="Exit" read={read("exitPrice", "exitAt")}>
            {open ? <span className="text-ink-2">Open</span> : <><span className="mono">{trade.exitPrice ?? "–"}</span> <span className="text-small text-ink-2">{trade.exitTime}</span></>}
          </Fact>
          <Fact label="Stop" read={read("stopPrice")}><span className="mono">{trade.stopPrice ?? "–"}</span></Fact>
          <Fact label="Target" read={read("targetPrice")}><span className="mono">{trade.targetPrice ?? "–"}</span></Fact>
          <Fact label="Setup" read={read("setup")}>{trade.setup?.name ?? "–"}</Fact>
          {read("instrument", "direction") && <Fact label="Instrument" read>{tradeName(trade, "–")}</Fact>}
          {trade.pips && (
            <>
              <Fact label="Result"><span className="mono">{trade.pips.result === null ? "–" : formatPips(trade.pips.result)}</span></Fact>
              <Fact label="Risk"><span className="mono">{trade.pips.risk === null ? "–" : `${trade.pips.risk.toFixed(1)} pips`}</span></Fact>
            </>
          )}
        </dl>
        {trade.pnlAuto && <p className="text-small text-ink-2">P&amp;L worked out from the prices. Edit the trade to type your broker&apos;s figure.</p>}
        {trade.lesson && <p className="break-words"><span className="font-semibold">Lesson: </span>{trade.lesson}</p>}
        <Button variant="quiet" onClick={() => setEditing(true)}>Edit trade</Button>
      </Card>

      {trade.plan && <PlanBehind plan={trade.plan} />}
      <ScreenshotsCard shots={trade.screenshots} link={() => screenshotUploadUrl(trade.id)} />
      <Marks trade={trade} lists={lists} />
      <CommentsCard comments={trade.comments} onAdd={(body) => addComment(trade.id, body)} />

      <CoachSection coach={trade.coach} queued={trade.reviewQueued} waiting="No review yet." earlier={trade.claude} />

      <Button variant="danger" onClick={() => setRemoving(true)}>Remove trade</Button>

      <TradeSheet open={editing} onClose={() => setEditing(false)} lists={lists} trade={trade} />
      <ConfirmSheet open={removing} title="Remove this trade?" message="It leaves the journal and the stats." confirmLabel="Remove" onConfirm={remove} onCancel={() => setRemoving(false)} />
    </div>
  );
}

/** The planned trade this one came from. */
function PlanBehind({ plan }: { plan: PlanView }) {
  return (
    <section aria-label="The plan" className="space-y-1.5">
      <SectionLabel>The plan</SectionLabel>
      <Card className="space-y-4 p-4">
        <PlanFacts plan={plan} />
        <ShotGrid shots={plan.screenshots} />
        <Button variant="quiet" href={`/track/trading/plan/${plan.id}`}>Open the plan</Button>
      </Card>
    </section>
  );
}

type RuleChoice = RuleResult | "none";

/** Tags, emotions and rules save as they're tapped. */
function Marks({ trade, lists }: { trade: TradeView; lists: TradingLists }) {
  const toast = useToast();
  const [marks, setMarks] = useOptimistic(
    { tags: trade.tags.map((t) => t.name), emotions: trade.emotions.map((e) => e.name), rules: trade.rules.map(({ name, result }) => ({ rule: name, result })) },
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
  const ruleNames = withUsed(lists.rules.map((rule) => rule.name), trade.rules.map((rule) => rule.name));
  return (
    <section aria-label="Tags and rules" className="space-y-1.5">
      <SectionLabel>Tags and rules</SectionLabel>
      <Card className="space-y-3 p-4">
        <ChipGroup legend="Mistakes" options={withUsed(tagNames("mistake"), usedTags("mistake"))} selected={marks.tags} onToggle={(name) => save({ tags: flip(marks.tags, name) })} />
        <ChipGroup legend="Done well" options={withUsed(tagNames("positive"), usedTags("positive"))} selected={marks.tags} onToggle={(name) => save({ tags: flip(marks.tags, name) })} />
        <ChipGroup legend="Emotions" options={withUsed(lists.emotions.map((e) => e.name), trade.emotions.map((e) => e.name))} selected={marks.emotions} onToggle={(name) => save({ emotions: flip(marks.emotions, name) })} />
        {ruleNames.length === 0 ? (
          <p className="text-small text-ink-2">Add your rules under Accounts, tags and rules to mark them here.</p>
        ) : (
          ruleNames.map((rule) => (
            <SegmentedControl<RuleChoice>
              key={rule}
              name={`rule-${rule}`}
              legend={rule}
              options={[{ value: "none", label: "Not checked" }, { value: "followed", label: "Followed" }, { value: "broken", label: "Broken" }]}
              value={marks.rules.find((mark) => mark.rule === rule)?.result ?? "none"}
              onChange={(choice) => markRule(rule, choice)}
            />
          ))
        )}
      </Card>
    </section>
  );
}
