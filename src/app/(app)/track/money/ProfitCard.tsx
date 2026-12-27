"use client";

import { Check, Repeat } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/Button";
import { Section } from "@/components/Section";
import { pressField } from "@/components/shell/press";
import { ToneSquare } from "@/components/TonePicker";
import { useOpenKey } from "@/components/useSheetDialog";
import { dayMonth, monthName } from "@/lib/dates";
import { goalAmount, goalEstimate, goalHref } from "@/lib/goals";
import { formatMoney } from "@/lib/money";
import { markReachedSeen } from "@/server/actions/goals";
import type { GoalChoices, ProfitCardData } from "@/server/services/goals";
import { GoalSheet } from "../../grow/GoalSheet";
import { GoalMeter } from "../../grow/parts";

type Part = ProfitCardData["month"];

type Props = { today: string; card: ProfitCardData; choices: GoalChoices; yearGoals: { id: number; name: string; period: string }[] };

/** What reselling and trading made with real money: this month big, this year beside it, each against its goal, and which lists it came from. */
export function ProfitCard({ today, card: { month, year }, choices, yearGoals }: Props) {
  const [adding, setAdding] = useState<string | null>(null);
  const sheetKey = useOpenKey(adding !== null);
  useAnswer([month, year]);
  return (
    <Section label="Profit">
      <div className="glass overflow-hidden rounded-panel">
        <div className="desk:grid desk:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <Period today={today} part={month} title={monthName(month.period, today)} big onAdd={() => setAdding(month.period)} />
          <Period today={today} part={year} title={year.period} onAdd={() => setAdding(year.period)} />
        </div>
        {month.lists.length > 0 && (
          <ul aria-label={`Where ${monthName(month.period, today)}’s profit came from`} className="flex flex-wrap gap-x-6 border-t border-line px-5 py-1.5 desk:px-6">
            {month.lists.map(({ list, net }) => (
              <li key={list.id}>
                <Link href={`/track/money?list=${list.id}`} className="flex min-h-11 items-center gap-2 text-sm">
                  <ToneSquare tone={list.colour} />
                  <span className="wrap-anywhere">{list.name}</span>
                  <span className="mono font-medium">{signed(net, month.currency)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      <GoalSheet key={sheetKey} open={adding !== null} onClose={() => setAdding(null)} today={today} choices={choices} yearGoals={yearGoals} draft={{ period: adding ?? month.period, name: "Profit", source: { type: "profit", listId: null, currency: "EUR" }, repeats: true }} />
    </Section>
  );
}

const signed = (minor: number, currency: string) => `${minor > 0 ? "+" : ""}${formatMoney(minor, currency)}`;

/** The background answers once for a goal that was reached, the first time he sees it here. */
function useAnswer(parts: Part[]) {
  const fresh = parts.flatMap(({ goal }) => (goal && goal.progress.state === "done" && !goal.seen ? [goal.id] : []));
  const answered = useRef(false);
  const ids = fresh.join(" ");
  useEffect(() => {
    if (!ids || answered.current) return;
    answered.current = true;
    pressField();
    for (const id of ids.split(" ")) void markReachedSeen(Number(id)).catch(() => {});
  }, [ids]);
}

function Period({ today, part: { period, goal, net, currency, others }, title, big, onAdd }: { today: string; part: Part; title: string; big?: boolean; onAdd: () => void }) {
  return (
    <div role="group" aria-label={`Profit, ${title}`} className={`flex min-w-0 flex-col gap-3 p-5 desk:p-6 ${big ? "" : "border-t border-line desk:border-l desk:border-t-0"}`}>
      <h3 className="eyebrow flex items-center gap-2">
        {title}
        {goal?.repeats && <span title="Repeats" className="inline-flex"><Repeat aria-hidden strokeWidth={1.8} className="size-3.5" /><span className="sr-only">, repeats</span></span>}
      </h3>
      <div>
        <p className={`${big ? "figure-xl" : "figure-md"} tracking-[-0.03em] whitespace-nowrap`}>{formatMoney(net, currency)}</p>
        {goal && <p className="mt-0.5 text-sm text-ink-2">of <Link href={goalHref(goal.id)} className="mono -my-3 inline-flex min-h-11 min-w-11 items-center underline decoration-ink-3 underline-offset-4">{goalAmount(goal.progress.target, goal.source)}</Link></p>}
        {others.map((one) => <p key={one.currency} className="text-small text-ink-2">Also <span className="mono">{signed(one.net, one.currency)}</span>, not added up</p>)}
      </div>
      {goal ? (
        <>
          <GoalMeter goal={goal} />
          <Way goal={goal} period={period} today={today} />
        </>
      ) : (
        <Button variant="quiet" size="small" onClick={onAdd} className="self-start">Set a goal for {title}</Button>
      )}
    </div>
  );
}

/** What is left, and when it gets there. */
function Way({ goal: { progress, source }, period, today }: { goal: NonNullable<Part["goal"]>; period: string; today: string }) {
  if (progress.state === "done") {
    return <p className="flex items-center gap-2 text-sm font-medium text-ok-text"><Check aria-hidden strokeWidth={2.2} className="size-4.5" />{progress.reachedOn ? `Hit on ${dayMonth(progress.reachedOn)}` : "Hit"}</p>;
  }
  const estimate = goalEstimate(progress, period, today);
  const money = (minor: number) => <span className="mono text-ink">{goalAmount(minor, source)}</span>;
  return (
    <p className="text-sm text-ink-2">
      {money(progress.target - progress.value)} to go
      {estimate && ("by" in estimate ? <> · at this pace, <span className="text-ink">{estimate.by.slice(0, 4) === today.slice(0, 4) ? dayMonth(estimate.by) : `${dayMonth(estimate.by)} ${estimate.by.slice(0, 4)}`}</span></> : <> · {money(estimate.perWeek)} a week gets there</>)}
    </p>
  );
}
