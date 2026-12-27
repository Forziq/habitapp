"use client";

import { ListChecks, Pencil } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { LockedLine, MoneyToggle, useCalm } from "@/components/Calm";
import { Card } from "@/components/Card";
import { IconButton } from "@/components/IconButton";
import { ListGroup } from "@/components/ListGroup";
import { Meter } from "@/components/Meter";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { plainGroups } from "@/lib/trade-charts";
import { KIND_LABELS, shortR } from "@/lib/trading";
import { setupUploadUrl } from "@/server/actions/trading";
import type { SetupViewData } from "@/server/queries";
import { FewNote, GroupChart } from "../../charts/GroupChart";
import { TradeListRow } from "../../rows";
import { ScreenshotsCard } from "../../Screenshots";
import { Lead, Pnl, Rates, rulesOf, TooFew, useLead, useWinRate } from "../../shared";
import { SetupSheet } from "./SetupSheet";

/** One setup of the playbook: what it came to, what has to be there first, how it should look, and its trades. */
export function SetupDetail({ side, setup, stats: result, trades }: SetupViewData) {
  const [editing, setEditing] = useState(false);
  const paper = result.kind !== null && result.kind !== "live";
  return (
    <div className="flex flex-col gap-5.5 desk:gap-6">
      <PageHeader
        title={setup.name}
        back={{ href: `/track/trading/lists?side=${side}&show=setups`, label: "Setups" }}
        beside={setup.archived ? <Badge tone="dashed" className="on-field">Archived</Badge> : undefined}
        actions={<IconButton label="Edit setup" onClick={() => setEditing(true)} icon={<Pencil aria-hidden strokeWidth={1.8} className="size-4.5" />} />}
      />

      <section aria-label="What it came to" className={`glass side-wash overflow-hidden rounded-hero desk:grid desk:grid-cols-[minmax(300px,1fr)_minmax(0,1.6fr)] ${paper ? "border-[1.5px]! border-dashed! border-ink-3!" : ""}`}>
        <CameTo result={result} />
        <div className="border-t border-line p-5 desk:border-l desk:border-t-0 desk:p-6">
          <h2 className="eyebrow">What it is</h2>
          {setup.idea ? <p className="mt-2 whitespace-pre-line wrap-anywhere">{setup.idea}</p> : <Button variant="ghost" size="small" onClick={() => setEditing(true)} className="-ml-3 mt-1">Write it down</Button>}
        </div>
      </section>

      <div className="flex flex-col gap-5.5 desk:grid desk:grid-cols-2 desk:items-start desk:gap-6">
        <Conditions setup={setup} result={result} onAdd={() => setEditing(true)} />
        <ScreenshotsCard label="How it should look" add="Add an example" shots={setup.examples} link={() => setupUploadUrl(setup.id)} />
      </div>

      {trades.length > 0 && (
        <Section label="Its latest trades">
          <ListGroup label="Its latest trades">{trades.map((trade) => <TradeListRow key={trade.id} trade={trade} showDay hideKind />)}</ListGroup>
        </Section>
      )}
      <SetupSheet open={editing} onClose={() => setEditing(false)} setup={setup} />
    </div>
  );
}

function CameTo({ result: { stats, currency, kind } }: { result: SetupViewData["stats"] }) {
  const { calm, hidden, locked } = useCalm();
  const { overall } = stats;
  const rules = rulesOf(stats.byRules);
  const lead = useLead({ marked: rules.marked, r: overall.totalR });
  const winRate = useWinRate(overall);
  if (locked) return <div className="px-5 desk:px-6"><LockedLine title="What it came to" /></div>;
  const some = currency !== null && overall.trades > 0;
  return (
    <div className="flex flex-col gap-3.5 p-5 desk:p-6">
      <div className="flex min-h-6 items-center justify-between gap-3">
        <h2 className="eyebrow">{lead === "rules" ? "Rules" : lead === "r" ? "R" : "Net"}, all of it</h2>
        {kind && kind !== "live" && <Badge tone="dashed">{KIND_LABELS[kind]}</Badge>}
      </div>
      {!some ? (
        <p className="text-lg font-medium text-ink-2">No trades yet</p>
      ) : (
        <>
          <Lead {...rules} r={overall.totalR} sum={{ minor: overall.net, currency }} none={<p className="text-lg font-medium">Rules not checked yet</p>} className="text-[2.5rem]" />
          <p className="text-small text-ink-2">
            <span className="mono">{overall.trades}</span> {overall.trades === 1 ? "trade" : "trades"}
            {overall.totalR !== null && lead !== "r" && lead !== "money" && <> · <span className="mono">{shortR(overall.totalR)}</span></>}
            {!hidden && lead !== "money" && <> · <Pnl minor={overall.net} currency={currency} /></>}
          </p>
          {overall.trades < calm.ratesFrom ? <TooFew trades={overall.trades} /> : <Rates rates={[{ label: "Win rate", note: `${overall.wins} of ${overall.trades}`, figure: winRate }, { label: "Average", note: "a trade", figure: overall.avgR === null ? "–" : shortR(overall.avgR) }]} />}
          <MoneyToggle className="-my-2 -ml-3.5 self-start" />
        </>
      )}
    </div>
  );
}

/** What has to be there, with how often it was, and what the trades that had it all came to. */
function Conditions({ setup, result: { stats, currency }, onAdd }: { setup: SetupViewData["setup"]; result: SetupViewData["stats"]; onAdd: () => void }) {
  const { locked } = useCalm();
  if (setup.conditions.length === 0) {
    return (
      <Section label="Before you take it">
        <Card className="flex flex-col items-start gap-3 p-5">
          <p className="flex items-center gap-2 text-sm text-ink-2"><ListChecks aria-hidden strokeWidth={1.8} className="size-4 shrink-0" />Nothing written down yet. Each trade is then ticked against it.</p>
          <Button variant="quiet" onClick={onAdd}>Add conditions</Button>
        </Card>
      </Section>
    );
  }
  const groups = plainGroups(stats.byConditions, (label) => (label.startsWith("Every") ? "All there" : "Missing"));
  return (
    <Section label="Before you take it" aside={<><span className="mono">{setup.conditions.length}</span> {setup.conditions.length === 1 ? "condition" : "conditions"}</>}>
      <Card className="flex flex-col px-5 py-1">
        <ol className="divide-y divide-line">
          {setup.conditions.map(({ id, text, there, checked }, i) => (
            <li key={id} className="flex min-h-14 items-center gap-3 py-2.5">
              <span className="mono w-5 shrink-0 text-ink-2">{i + 1}</span>
              <span className="min-w-0 flex-1 wrap-anywhere">{text}</span>
              {checked > 0 && (
                <span className="flex w-20 shrink-0 flex-col gap-1.5 text-right">
                  <span className="text-xs text-ink-2">there <span className="mono">{there}</span> of <span className="mono">{checked}</span></span>
                  <Meter part={there / checked} label={`There on ${there} of ${checked} trades`} />
                </span>
              )}
            </li>
          ))}
        </ol>
        {!locked && currency !== null && groups.length > 0 && (
          <div className="flex flex-col gap-3 border-t border-line py-4">
            <GroupChart name="Everything there, or not" groups={groups} currency={currency} shape="bars" half={false} />
            <FewNote charts={[groups]} />
          </div>
        )}
      </Card>
    </Section>
  );
}
