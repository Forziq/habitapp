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
        <Conditions setup={setup} onAdd={() => setEditing(true)} />
      </section>

      <div className="flex flex-col gap-5.5 desk:grid desk:grid-cols-2 desk:items-start desk:gap-6">
        <div className="flex min-w-0 flex-col gap-5.5 desk:gap-6">
          <Section label="What it is">
            <Card className="p-5">
              {setup.idea ? <p className="whitespace-pre-line wrap-anywhere">{setup.idea}</p> : <Button variant="ghost" size="small" onClick={() => setEditing(true)} className="-my-2 -ml-3">Write it down</Button>}
            </Card>
          </Section>
          <AllThere result={result} />
        </div>
        <ScreenshotsCard label="How it should look" add="Add an example" shots={setup.examples} link={() => setupUploadUrl(setup.id)} />
      </div>

      {trades.length > 0 && (
        <Section label="Its latest trades">
          <ListGroup label="Its latest trades">{trades.map((trade) => <TradeListRow key={trade.id} trade={trade} showDay hideKind hideSetup />)}</ListGroup>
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
        <h2 className="eyebrow">{lead === "rules" ? "Rules" : lead === "r" ? "R" : "Net"}, all trades</h2>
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

/** What has to be there before it's taken, with how often it was. */
function Conditions({ setup, onAdd }: { setup: SetupViewData["setup"]; onAdd: () => void }) {
  return (
    <section aria-label="Before you take it" className="border-t border-line p-5 desk:border-l desk:border-t-0 desk:p-6">
      <h2 className="eyebrow">Before you take it</h2>
      {setup.conditions.length === 0 ? (
        <div className="mt-3 flex flex-col items-start gap-3">
          <p className="text-sm text-ink-2">Write down what has to be there. You tick it on each trade.</p>
          <Button onClick={onAdd}><ListChecks aria-hidden strokeWidth={1.8} className="size-4.5" />Add conditions</Button>
        </div>
      ) : (
        <ol className="mt-1 divide-y divide-line">
          {setup.conditions.map(({ id, text, there, checked }, i) => (
            <li key={id} className="flex min-h-13 items-center gap-3 py-2">
              <span className="mono w-4 shrink-0 text-ink-2">{i + 1}</span>
              <span className="min-w-0 flex-1 font-medium wrap-anywhere">{text}</span>
              {checked > 0 && (
                <span className="flex w-20 shrink-0 flex-col gap-1.5 text-right">
                  <span className="text-xs text-ink-2">there <span className="mono">{there}</span> of <span className="mono">{checked}</span></span>
                  <Meter part={there / checked} label={`There on ${there} of ${checked} trades`} />
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** Trades that had it all, against those where something was missing. */
function AllThere({ result: { stats, currency } }: { result: SetupViewData["stats"] }) {
  const { locked } = useCalm();
  const groups = plainGroups(stats.byConditions, (label) => (label.startsWith("Every") ? "All there" : "Missing"));
  if (locked || currency === null || groups.length === 0) return null;
  return (
    <Section label="All there, or not">
      <Card className="flex flex-col gap-3 p-5">
        <GroupChart name="Result" groups={groups} currency={currency} shape="bars" half={false} />
        <FewNote charts={[groups]} />
      </Card>
    </Section>
  );
}
