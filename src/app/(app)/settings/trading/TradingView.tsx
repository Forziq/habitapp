"use client";

import type { ReactNode } from "react";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Toggle } from "@/components/Toggle";
import { CALM_SETTINGS_OFF, COMPARE_LAST, DEFAULT_CALM_SETTINGS, RATES_FROM, SIZE_DRIFT, type CalmSettings } from "@/lib/trading-calm";
import type { AppSettings } from "@/server/services/settings";
import { ActionRow, Row, RowLabel, Section } from "../ui";
import { useSettings } from "../useSettings";

type SwitchKey = { [Key in keyof CalmSettings]: CalmSettings[Key] extends boolean ? Key : never }[keyof CalmSettings];
type ChoiceKey = Exclude<keyof CalmSettings, SwitchKey>;

const KEYS = Object.keys(DEFAULT_CALM_SETTINGS) as (keyof CalmSettings)[];

/** How loud results are in the trading journal: each idea is a setting of its own. */
export function TradingView({ settings }: { settings: AppSettings }) {
  const { current, save } = useSettings(settings);
  const is = (all: CalmSettings) => KEYS.every((key) => current[key] === all[key]);

  const onOff = (key: SwitchKey, title: string, note: string) => (
    <Row>
      <RowLabel title={title} note={note} />
      <Toggle id={key} label={title} checked={current[key]} onChange={(on) => save({ [key]: on })} />
    </Row>
  );
  function pick<Key extends ChoiceKey>(key: Key, title: string, note: string, options: { value: CalmSettings[Key]; label: ReactNode }[]) {
    return (
      <Row className="flex-wrap">
        <span className="min-w-52 flex-1"><RowLabel title={title} note={note} /></span>
        <SegmentedControl name={key} legend={title} hideLegend options={options} value={current[key] as CalmSettings[Key]} onChange={(value) => save({ [key]: value })} className="w-full desk:w-72" />
      </Row>
    );
  }
  const none = (value: number, label: ReactNode) => (value === 0 ? "Off" : label);

  return (
    <>
      <Section title="While you trade" note="Futures and forex. Loss limits show as full losses left, and Solana stays as it is.">
        {onOff("tradingHideUntilWrap", "Hide results until the wrap-up", "On a market day, no balance, result or R until you save it")}
      </Section>

      <Section title="Calmer screens" note="What’s left before a loss limit always shows, and so does a broken rule.">
        {onOff("tradingNeutralColours", "Neutral colours", "Won is solid and lost is outlined, without green and red")}
        {pick("tradingLead", "Show first", "With Rules or R, money waits behind a tap", [{ value: "rules", label: "Rules" }, { value: "r", label: "R" }, { value: "money", label: "Money" }])}
        {onOff("tradingWriteFirst", "Write before the result", "The wrap-up shows what the day came to after you save")}
        {pick("tradingCalendar", "Calendar shows", "Whether each day kept the rules, or what it came to", [{ value: "rules", label: "Rules" }, { value: "result", label: "Result" }])}
        {pick("tradingFoldTotals", "Fold the totals", "The month’s total and its line, until you ask", [{ value: "never", label: "Never" }, { value: "session", label: "While trading" }, { value: "always", label: "Always" }])}
      </Section>

      <Section title="Against overconfidence">
        {onOff("tradingRateRange", "Win rate as a range", "Where it’s likely to be, not one figure")}
        {pick("tradingRatesFrom", "Rates start at", "Trades needed before a rate shows", RATES_FROM.map((value) => ({ value, label: <span className="mono">{value}</span> })))}
        {onOff("tradingWithoutBest", "Without your best trade", "Shows if one trade carries the total")}
        {pick("tradingSizeDrift", "Bigger than usual", "A note when a trade risks this much more", SIZE_DRIFT.map((value) => ({ value, label: none(value, <span className="mono">+{value}%</span>) })))}
        {onOff("tradingLuck", "Good trade or good luck", "Rules kept or broken against won or lost")}
      </Section>

      <Section title="Against self-doubt">
        {onOff("tradingLosingRuns", "Losing runs in context", "How long a run is normal at your win rate")}
        {onOff("tradingPlannedLoss", "Planned losses", "Names a loss that kept the rules and the stop")}
        {pick("tradingCompareLast", "Compare the last", "Your latest trades against as many before", COMPARE_LAST.map((value) => ({ value, label: none(value, <span className="mono">{value}</span>) })))}
      </Section>

      <Section title="All at once">
        <ActionRow label="Turn everything on" disabled={is(DEFAULT_CALM_SETTINGS)} onClick={() => save(DEFAULT_CALM_SETTINGS)} />
        <ActionRow label="Turn everything off" disabled={is(CALM_SETTINGS_OFF)} onClick={() => save(CALM_SETTINGS_OFF)} />
      </Section>
    </>
  );
}
