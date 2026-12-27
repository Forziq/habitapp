"use client";

import { Check, ChevronRight, Heart, Smile, Tag, TriangleAlert, X, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useCalm } from "@/components/Calm";
import { Section } from "@/components/Section";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { AGE_NAMES, HOLD_NAMES } from "@/lib/solana/stats";
import { hourGroups, isUnmarked, listedGroups, plainGroups, weekdayGroups, type BreakGroup } from "@/lib/trade-charts";
import { formatPnl, formatSol, MARKET_SESSIONS, MIN_GROUP, shortR, SOL_CURRENCY, solFigure, type StatGroup, type TradingStats } from "@/lib/trading";
import { luckOf, netWithoutBest, rWithoutBest } from "@/lib/trading-calm";
import type { StatsResult } from "@/server/services/trading";
import { FewNote, GroupChart } from "./charts/GroupChart";
import { RBars } from "./charts/RBars";
import { Pnl, toneOf } from "./shared";

type Chart = { name: string; groups: BreakGroup[] | null; /** In place of an empty chart. */ none?: { Icon: LucideIcon; text: string } };
type Tab = { name: string; charts: Chart[]; /** One line under the charts. */ note?: string };

const moodShort = (label: string) => label.split(" ")[0];
const withoutUnmarked = (groups: StatGroup[]) => groups.filter((one) => one.key !== "");

/** Where the result comes from, one question at a time, and what broken rules cost as its last row. */
export function Breakdowns({ data, period }: { data: StatsResult; /** "December": what the figures are of. */ period: string }) {
  const { stats, solana, currency } = data;
  const [phoneTab, setPhoneTab] = useState(0);
  const [deskTab, setDeskTab] = useState(0);
  const { calm, locked } = useCalm();
  if (locked || currency === null || stats.overall.trades === 0) return null;
  const shape = solana ? "stems" : "bars";

  const setup: Chart = { name: "Setup", groups: isUnmarked(stats.bySetup) ? null : plainGroups(stats.bySetup), none: { Icon: Tag, text: "No setups yet. Add one on a trade’s page." } };
  const market: Chart[] = stats.byMarket.length > 0 ? [{ name: "Market", groups: plainGroups(stats.byMarket) }] : [];
  const session: Chart[] = stats.bySession.length > 0 ? [{ name: "Session", groups: listedGroups(stats.bySession, MARKET_SESSIONS.map((name) => [name, name] as const)) }] : [];
  const mistakes: Tab = {
    name: "Mistakes",
    charts: [
      { name: "What each mistake came to", groups: stats.byMistake.length > 0 ? plainGroups(stats.byMistake) : null, none: { Icon: TriangleAlert, text: "No mistakes marked yet. Tag them on a trade’s page." } },
      ...(stats.byGood.length > 0 ? [{ name: "Done well", groups: plainGroups(stats.byGood) }] : []),
    ],
    note: stats.byMistake.some((one) => one.trades > 0) ? "A trade with two mistakes counts in both" : undefined,
  };
  const when: Tab = { name: "When", charts: [...session, { name: "Weekday", groups: weekdayGroups(stats.byWeekday, solana !== null) }, { name: "Hour", groups: hourGroups(stats.byHour) }] };
  const you: Tab = {
    name: "You",
    charts: [
      { name: "Felt", groups: isUnmarked(stats.byEmotion) ? null : plainGroups(withoutUnmarked(stats.byEmotion)), none: { Icon: Heart, text: "No feelings marked yet. Add them on a trade’s page." } },
      { name: "Mood before", groups: isUnmarked(stats.byMood) ? null : plainGroups(withoutUnmarked(stats.byMood), moodShort), none: { Icon: Smile, text: "No mood saved yet. It’s asked before a session." } },
    ],
  };
  const held: Chart | null = solana && { name: "Time held", groups: listedGroups(solana.byHold, HOLD_NAMES) };
  const age: Chart | null = solana && { name: "Token’s age when bought", groups: listedGroups(solana.byAge, AGE_NAMES) };
  const bought: Tab | null = solana && { name: "Bought", charts: [{ name: "Bought on", groups: plainGroups(solana.byVenue) }, setup] };

  const trades = <RBars results={stats.results} without={stats.overall.trades - stats.results.length} />;
  const phoneTabs: Tab[] = held && age && bought ? [{ name: "Held", charts: [held] }, { name: "Age", charts: [age] }, bought, when, you, mistakes] : [{ name: "Trades", charts: [] }, { name: "Setup", charts: [setup, ...market] }, when, you, mistakes];
  const deskTabs: Tab[] = held && age && bought ? [{ name: "Time", charts: [held, age] }, bought, when, you, mistakes] : [{ name: "Setup", charts: [setup, ...market] }, when, you, mistakes];
  const draw = (tab: Tab) => <Charts tab={tab} currency={currency} shape={shape} />;

  return (
    <Section label="Where it comes from" aside={<span className="on-field">{period}</span>} className="h-full">
      <div className="glass flex flex-1 flex-col overflow-hidden rounded-panel">
        <div className="flex flex-col gap-3.5 pb-4 pt-5 desk:hidden">
          <div className="px-5"><Tabs name="group-phone" tabs={phoneTabs} at={phoneTab} onChange={setPhoneTab} /></div>
          {phoneTabs[phoneTab].charts.length === 0 ? trades : <div className="px-5">{draw(phoneTabs[phoneTab])}</div>}
        </div>
        <div className={`flex-1 p-6 max-desk:hidden ${solana ? "" : "grid grid-cols-2 gap-8"}`}>
          {!solana && <div className="flex min-w-0 flex-col gap-3"><h3 className="text-small font-medium text-ink-2">Every trade in R</h3><div className="-ml-4">{trades}</div></div>}
          <div className="flex min-w-0 flex-col gap-4">
            <Tabs name="group-desk" tabs={deskTabs} at={deskTab} onChange={setDeskTab} />
            {draw(deskTabs[deskTab])}
          </div>
        </div>
        {solana && Number(solana.otherFees) > 0 && <p className="text-small px-5 pb-4 text-ink-2 desk:px-6">Another <span className="mono">{formatSol(Number(solana.otherFees))}</span> went on failed attempts and reclaiming deposits.</p>}
        <BrokenRules stats={stats} currency={currency} period={period} shape={shape} />
        {calm.luck && <LuckRow stats={stats} period={period} />}
        {calm.withoutBest && <WithoutBestRow stats={stats} currency={currency} />}
      </div>
    </Section>
  );
}

function Tabs({ name, tabs, at, onChange }: { name: string; tabs: Tab[]; at: number; onChange: (at: number) => void }) {
  return <SegmentedControl small name={name} legend="Group by" hideLegend options={tabs.map((tab, value) => ({ value, label: tab.name }))} value={at} onChange={onChange} />;
}

function Charts({ tab, currency, shape }: { tab: Tab; currency: string; shape: "bars" | "stems" }) {
  const half = tab.charts.length > 1;
  return (
    <div className="flex flex-col gap-3.5">
      <div className={`flex flex-col gap-4 ${half ? "desk:grid desk:grid-cols-2 desk:gap-6" : ""}`}>
        {tab.charts.map(({ name, groups, none }) =>
          groups === null ? (
            <div key={name}>
              <h3 className="eyebrow">{name}</h3>
              {none && <p className="mt-1.5 flex items-center gap-2 text-sm text-ink-2"><none.Icon aria-hidden strokeWidth={1.8} className="size-4 shrink-0" />{none.text}</p>}
            </div>
          ) : (
            <GroupChart key={name} name={name} groups={groups} currency={currency} shape={shape} half={half} />
          ),
        )}
      </div>
      <FewNote charts={tab.charts.flatMap(({ groups }) => (groups ? [groups] : []))} />
      {tab.note && <p className="text-small text-ink-2">{tab.note}</p>}
    </div>
  );
}

/** What the trades that broke a rule came to. The sheet sets them against the ones that kept them all. */
function BrokenRules({ stats, currency, period, shape }: { stats: TradingStats; currency: string; period: string; shape: "bars" | "stems" }) {
  const [open, setOpen] = useState(false);
  const { hidden } = useCalm();
  const { byRules, brokenRules, overall } = stats;
  const broken = byRules.find((one) => one.key === "broken");
  const kept = byRules.find((one) => one.key === "kept");
  const enough = (broken?.trades ?? 0) >= MIN_GROUP && (kept?.trades ?? 0) >= MIN_GROUP;
  const amount = (minor: number) => (currency === SOL_CURRENCY ? solFigure(minor) : formatPnl(minor, currency));
  const n = (value: number): ReactNode => <span className="mono">{value}</span>;
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className="flex min-h-14 w-full items-center gap-3 border-t border-line px-5 py-2 text-left -outline-offset-2 hover:bg-row desk:px-6">
        <span className="min-w-0 flex-1">
          <span className="block text-[0.9375rem] font-medium">What broken rules cost</span>
          <span className="text-small block text-ink-2">
            {byRules.length === 0 ? "Mark rules on a trade’s page and they show here" : broken ? <>{n(broken.trades)} of {n(overall.trades)} broke one{!enough && ", too few to judge"}</> : <>None broken in {n(kept!.trades)} {kept!.trades === 1 ? "trade" : "trades"}</>}
          </span>
        </span>
        {broken && (!hidden || broken.totalR !== null) && <span className={`mono shrink-0 font-medium ${!enough ? "text-ink-2" : toneOf(hidden ? broken.totalR! : broken.net)}`}>{hidden ? shortR(broken.totalR!) : amount(broken.net)}</span>}
        <ChevronRight aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0 text-ink-3" />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="What broken rules cost" intro={period}>
        <div className="flex flex-col gap-4">
          {enough && broken ? (
            <div>
              <p className="text-small text-ink-2">Trades that broke a rule</p>
              <Pnl minor={broken.net} currency={currency} r={broken.totalR} sum className="text-[2rem] leading-tight tracking-[-0.03em]" />
            </div>
          ) : (
            <div>
              <p className="text-title">{byRules.length === 0 ? "No rules marked yet" : "Too few to compare yet"}</p>
              <p className="text-small text-ink-2">{byRules.length === 0 ? "Mark them on a trade’s page: followed or broken." : <>Both sides need {n(MIN_GROUP)} trades</>}</p>
            </div>
          )}
          {byRules.length > 0 && <GroupChart name="Kept against broken" groups={listedGroups(byRules, [["Rules kept", "Kept the rules"], ["A rule broken", "Broke one"]])} currency={currency} shape={shape} half={false} />}
          {brokenRules.length > 0 && (
            <div>
              <h3 className="eyebrow">Broken most</h3>
              <ul className="divide-y divide-line">
                {brokenRules.map((rule) => (
                  <li key={rule.name} className="flex min-h-11 items-center gap-3 py-1.5 text-[0.9375rem]">
                    <span className="min-w-0 flex-1 wrap-anywhere">{rule.name}</span>
                    <span aria-hidden className="flex max-w-[40%] flex-wrap justify-end gap-1">
                      {Array.from({ length: Math.min(rule.trades, 10) }, (_, i) => <span key={i} className={`size-[9px] border-[1.5px] border-ink ${shape === "stems" ? "rounded-full" : "rounded-[2px]"}`} />)}
                    </span>
                    <span className="mono">{rule.trades}×</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </Sheet>
    </>
  );
}

/** A trade can keep every rule and lose, or break one and win. The second is the one that teaches a bad habit. */
function LuckRow({ stats, period }: { stats: TradingStats; period: string }) {
  const [open, setOpen] = useState(false);
  const luck = luckOf(stats.byRules);
  if (!luck) return null;
  const { kept, broken } = luck;
  const cells = [
    { name: "Kept, won", count: kept.won, says: "Good trade", kept: true, won: true },
    { name: "Kept, lost", count: kept.lost, says: "Good trade, bad luck", kept: true, won: false },
    { name: "Broke one, won", count: broken.won, says: "Only luck", kept: false, won: true },
    { name: "Broke one, lost", count: broken.lost, says: "Avoidable", kept: false, won: false },
  ];
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className="flex min-h-14 w-full items-center gap-3 border-t border-line px-5 py-2 text-left -outline-offset-2 hover:bg-row desk:px-6">
        <span className="min-w-0 flex-1">
          <span className="block text-[0.9375rem] font-medium">Good trade or good luck</span>
          <span className="text-small block text-ink-2"><span className="mono">{broken.won}</span> broke a rule and won, <span className="mono">{kept.lost}</span> kept them and lost</span>
        </span>
        <ChevronRight aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0 text-ink-3" />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Good trade or good luck" intro={period}>
        <ul className="grid grid-cols-2 gap-2.5">
          {cells.map((cell) => (
            <li key={cell.name} className={`flex min-h-28 flex-col justify-between gap-2 rounded-panel p-4 ${!cell.kept && cell.won && cell.count > 0 ? "bg-warn-soft" : "row"}`}>
              <span className="flex items-center gap-1.5 text-sm font-medium">{cell.kept ? <Check aria-hidden strokeWidth={2.2} className="size-4 shrink-0" /> : <X aria-hidden strokeWidth={2.2} className="size-4 shrink-0" />}{cell.name}</span>
              <span><span className="mono block text-[2rem] font-medium leading-none">{cell.count}</span><span className="text-small mt-1.5 block text-ink-2">{cell.says}</span></span>
            </li>
          ))}
        </ul>
      </Sheet>
    </>
  );
}

/** Whether one trade carries the period. */
function WithoutBestRow({ stats, currency }: { stats: TradingStats; currency: string }) {
  const { hidden } = useCalm();
  if (stats.overall.trades < MIN_GROUP) return null;
  const found = hidden ? rWithoutBest(stats.results) : netWithoutBest(stats.curve);
  if (!found) return null;
  const amount = (value: number) => (hidden ? shortR(value) : currency === SOL_CURRENCY ? solFigure(value) : formatPnl(value, currency));
  return (
    <div className="flex min-h-14 items-center gap-3 border-t border-line px-5 py-2 desk:px-6">
      <span className="min-w-0 flex-1">
        <span className="block text-[0.9375rem] font-medium">Without your best trade</span>
        <span className="text-small block text-ink-2 wrap-anywhere">{found.carries ? `${found.name} made all of it, ` : `${found.name}, `}<span className="mono">{amount(found.best)}</span></span>
      </span>
      <span className={`mono shrink-0 font-medium ${toneOf(found.rest)}`}>{amount(found.rest)}</span>
    </div>
  );
}
