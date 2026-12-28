"use client";

import { useState } from "react";
import { Field, FieldError, fieldClass } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { PickMark } from "@/components/Tick";
import { useToast } from "@/components/Toast";
import { Toggle } from "@/components/Toggle";
import { DEFAULT_WORKOUTS_A_WEEK, fitsIn, GOAL_SOURCES, goalCurrency, isMonthPeriod, longParts, longPeriod, periodKind, periodName, SOURCE_NAMES, type GoalSource, type GoalSourceType } from "@/lib/goals";
import { monthName } from "@/lib/dates";
import { addMonths, CURRENCIES, HOME_CURRENCY, type Currency } from "@/lib/money";
import { KIND_LABELS, minorPerUnit, SOL_CURRENCY, TRADING_MODES, type TradingMode, type TradingSide } from "@/lib/trading";
import { createGoal, updateGoal } from "@/server/actions/goals";
import type { GoalChoices, GoalSourceInput } from "@/server/services/goals";

const FORM_ID = "goal-form";
const MONTHS_AHEAD = 12;
const YEARS_AHEAD = 2;
/** Months a long goal starts out with. */
export const LONG_START = 24;
const LONGER = "long";
const LAST_YEARS = 11;
/** From here on a list gets a field to search it. */
const SEARCH_FROM = 8;

export type GoalDraft = {
  /** Set: this goal is changed instead of a new one added. */
  id?: number;
  period: string;
  name?: string;
  source?: GoalSource;
  /** As stored. */
  target?: number;
  yearGoalId?: number | null;
  repeats?: boolean;
  /** When the smaller goals that are part of it are for: a new time may not hold them all. */
  partPeriods?: string[];
};

type Props = {
  open: boolean;
  onClose: () => void;
  today: string;
  choices: GoalChoices;
  yearGoals: { id: number; name: string; period: string }[];
  draft: GoalDraft;
  /** After adding one. */
  onAdded?: (id: number, type: GoalSourceType) => void;
};

/** What the target is called, by what is counted. */
const TARGET_LABELS: Record<Exclude<GoalSourceType, "tasks" | "steps">, string> = {
  habits: "Days done",
  list: "Tasks to finish",
  trades: "Trades",
  rules_kept: "Trades with every rule kept",
  pnl: "Result after fees",
  profit: "To make",
  saved: "To save",
  workout_weeks: "Weeks",
};

/** Adds a goal or changes one. Give it a new key each time it opens. */
export function GoalSheet({ open, onClose, today, choices, yearGoals, draft, onAdded }: Props) {
  const toast = useToast();
  const { source } = draft;
  /** What the goal had, without anything deleted since. */
  const still = (ids: number[], there: { id: number }[]) => ids.filter((id) => there.some((one) => one.id === id));
  const [name, setName] = useState(draft.name ?? "");
  const [period, setPeriod] = useState(draft.period);
  const [type, setType] = useState<GoalSourceType>(source?.type ?? "habits");
  const [habitIds, setHabitIds] = useState(source?.type === "habits" ? still(source.habitIds, choices.habits) : []);
  const [taskIds, setTaskIds] = useState(source?.type === "tasks" ? still(source.taskIds, choices.linkedTasks) : []);
  const [listId, setListId] = useState((source?.type === "list" ? still([source.listId], choices.lists)[0] : undefined) ?? choices.lists[0].id);
  const [side, setSide] = useState<TradingSide | null>(source?.type === "trades" ? source.side : null);
  const [kind, setKind] = useState<TradingMode>(source?.type === "trades" || source?.type === "rules_kept" || source?.type === "pnl" ? source.kind : choices.tradingMode);
  const [pnlCurrency, setPnlCurrency] = useState(source?.type === "pnl" ? source.currency : (choices.currencies[0] ?? "USD"));
  const [moneyListId, setMoneyListId] = useState<number>(source?.type === "saved" || (source?.type === "profit" && source.listId !== null) ? source.listId! : (choices.moneyLists[0]?.id ?? 0));
  const [moneyCurrency, setMoneyCurrency] = useState<Currency>(source?.type === "saved" || source?.type === "profit" ? source.currency : HOME_CURRENCY);
  /** Profit of one list only. */
  const [oneList, setOneList] = useState(source?.type === "profit" && source.listId !== null);
  const [repeats, setRepeats] = useState(draft.repeats ?? false);
  const [perWeek, setPerWeek] = useState(source?.type === "workout_weeks" ? source.perWeek : DEFAULT_WORKOUTS_A_WEEK);
  const [target, setTarget] = useState(() => (draft.target === undefined || source?.type === "tasks" || source?.type === "steps" ? "" : String(draft.target / (source && goalCurrency(source) !== null ? minorPerUnit(goalCurrency(source)!) : 1))));
  const [yearGoalId, setYearGoalId] = useState(draft.yearGoalId ?? null);
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  const month = today.slice(0, 7);
  const year = Number(today.slice(0, 4));
  const months = Array.from({ length: MONTHS_AHEAD }, (_, i) => addMonths(month, i));
  const years = Array.from({ length: YEARS_AHEAD }, (_, i) => String(year + i));
  const known = months.includes(period) || years.includes(period);
  const long = periodKind(period) === "long";
  const ends = long ? longParts(period) : { first: month, last: addMonths(month, LONG_START - 1) };
  const sources = GOAL_SOURCES.filter((one) => one !== "steps" || long);
  // Bigger goals that all of it is in, a year's before a long one.
  const parents = yearGoals.filter((goal) => goal.id !== draft.id && fitsIn(period, goal.period)).sort((a, b) => a.period.length - b.period.length);
  const letGo = draft.id === undefined || period === draft.period ? 0 : (draft.partPeriods ?? []).filter((part) => !fitsIn(part, period)).length;

  function chooseLength(value: string) {
    setPeriod(value === LONGER ? longPeriod(ends.first, ends.last) : value);
    if (value !== LONGER && type === "steps") setType("habits");
  }
  const parent = parents.some((goal) => goal.id === yearGoalId) ? yearGoalId : null;

  function chosenSource(): GoalSourceInput {
    switch (type) {
      case "habits":
        return { type, habitIds };
      case "tasks":
        return { type, taskIds };
      case "list":
        return { type, listId };
      case "trades":
        return { type, side, kind };
      case "rules_kept":
        return { type, kind };
      case "pnl":
        return { type, currency: pnlCurrency, kind };
      case "saved":
        return { type, list: moneyListId, currency: moneyCurrency };
      case "profit":
        return { type, list: oneList ? moneyListId : null, currency: moneyCurrency };
      case "workout_weeks":
        return { type, perWeek };
      case "steps":
        return { type };
    }
  }

  /** Without a target of its own. */
  const countless = type === "tasks" || type === "steps";
  const mayRepeat = !countless && !long;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const values = { name, period, source: chosenSource(), target: countless ? null : target, yearGoalId: parent, repeats: repeats && mayRepeat };
    if (draft.id !== undefined) {
      const result = await updateGoal(draft.id, values);
      setSaving(false);
      if (!result.ok) return setError(result.error);
      onClose();
      return toast("Goal saved");
    }
    const result = await createGoal(values);
    setSaving(false);
    if (!result.ok) return setError(result.error);
    onClose();
    pressField();
    toast("Goal added");
    onAdded?.(result.data.id, type);
  }

  const repeatLabel = isMonthPeriod(period) ? "Every month" : "Every year";
  const kindPicker = (
    <SegmentedControl name="goal-kind" legend="Which trades" options={TRADING_MODES.map((value) => ({ value, label: KIND_LABELS[value] }))} value={kind} onChange={setKind} />
  );

  return (
    <Sheet open={open} onClose={onClose} title={draft.id === undefined ? "Add a goal" : "Edit goal"} detent="large" primaryAction={{ label: saving ? "Saving…" : "Save", form: FORM_ID, working: saving }}>
      <form id={FORM_ID} onSubmit={save} noValidate className="flex flex-col gap-4">
        {error && <FieldError>{error}</FieldError>}
        <Field id="goal-name" label="Goal" strong maxLength={80} autoComplete="off" placeholder="Read every evening" value={name} onChange={(event) => setName(event.target.value)} />
        <div className="grid grid-cols-2 gap-3">
          <Field as="select" id="goal-period" label="For" value={long ? LONGER : period} onChange={(event) => chooseLength(event.target.value)}>
            {!known && !long && <option value={period}>{periodName(period, today)}</option>}
            <optgroup label="A month">{months.map((one) => <option key={one} value={one}>{periodName(one, today)}</option>)}</optgroup>
            <optgroup label="A year">{years.map((one) => <option key={one} value={one}>{one}</option>)}</optgroup>
            <optgroup label="Longer"><option value={LONGER}>A year or more</option></optgroup>
          </Field>
          <Field as="select" id="goal-source" label="Fills itself from" value={type} onChange={(event) => setType(event.target.value as GoalSourceType)}>
            {sources.map((one) => <option key={one} value={one}>{SOURCE_NAMES[one]}</option>)}
          </Field>
        </div>

        {long && (
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <Field as="select" id="goal-from" label="From" value={ends.first} onChange={(event) => setPeriod(longPeriod(event.target.value, ends.last))}>
                {startMonths(month, ends.first).map((one) => <option key={one} value={one}>{monthName(one, one)} {one.slice(0, 4)}</option>)}
              </Field>
            </div>
            <Field as="select" id="goal-until-month" label="Until" value={ends.last.slice(5)} onChange={(event) => setPeriod(longPeriod(ends.first, `${ends.last.slice(0, 4)}-${event.target.value}`))}>
              {Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0")).map((one) => <option key={one} value={one}>{monthName(`2026-${one}`, "2026-01")}</option>)}
            </Field>
            <Field as="select" id="goal-until-year" label="Year" value={ends.last.slice(0, 4)} onChange={(event) => setPeriod(longPeriod(ends.first, `${event.target.value}-${ends.last.slice(5)}`))}>
              {Array.from({ length: LAST_YEARS }, (_, i) => String(Number(ends.first.slice(0, 4)) + i)).map((one) => <option key={one} value={one}>{one}</option>)}
            </Field>
          </div>
        )}
        {letGo > 0 && <p className="text-small text-ink-2">{letGo === 1 ? "One goal that is part of it no longer fits, and is let go." : `${letGo} goals that are part of it no longer fit, and are let go.`}</p>}
        {type === "steps" && <p className="text-small text-ink-2">{draft.id === undefined ? "You add its steps next, on its own page." : "Its steps are on its own page."}</p>}

        {type === "habits" && <PickList key="habits" label="Which habits" items={choices.habits.map((habit) => ({ id: habit.id, title: habit.name }))} value={habitIds} onChange={setHabitIds} empty="No habits to count yet." />}
        {type === "tasks" && <PickList key="tasks" label="Which tasks" items={tasksToPick(choices, taskIds)} value={taskIds} onChange={setTaskIds} empty="No open tasks yet." />}
        {type === "list" && (
          <Field as="select" id="goal-list" label="Which list" value={listId} onChange={(event) => setListId(Number(event.target.value))}>
            {choices.lists.map((list) => <option key={list.id} value={list.id}>{list.name} ({list.openCount} open)</option>)}
          </Field>
        )}
        {type === "trades" && (
          <>
            <SegmentedControl
              name="goal-side"
              legend="Which side"
              options={[{ value: "all", label: "Both" }, { value: "futures_forex", label: "Futures & forex" }, { value: "solana", label: "Solana" }]}
              value={side ?? "all"}
              onChange={(value) => setSide(value === "all" ? null : (value as TradingSide))}
            />
            {side !== "solana" && kindPicker}
          </>
        )}
        {type === "rules_kept" && (
          <>
            {kindPicker}
            <p className="text-small text-ink-2">Futures and forex. A trade counts once every rule you had that day is marked followed.</p>
          </>
        )}
        {type === "pnl" && (
          <>
            <Field as="select" id="goal-currency" label="Currency" value={pnlCurrency} onChange={(event) => setPnlCurrency(event.target.value)}>
              {[...new Set([pnlCurrency, ...choices.currencies])].map((one) => <option key={one} value={one}>{one === SOL_CURRENCY ? "SOL (Solana)" : one}</option>)}
            </Field>
            {pnlCurrency !== SOL_CURRENCY && kindPicker}
          </>
        )}
        {(type === "saved" || type === "profit") && (
          <div className="grid grid-cols-[2fr_1fr] gap-3">
            <Field as="select" id="goal-money-list" label={type === "profit" ? "Profit from" : "Which money list"} value={type === "profit" && !oneList ? "" : moneyListId} onChange={(event) => { setOneList(event.target.value !== ""); if (event.target.value) setMoneyListId(Number(event.target.value)); }}>
              {type === "profit" && <option value="">Everything that counts</option>}
              {choices.moneyLists.map((list) => <option key={list.id} value={list.id}>{list.name}</option>)}
            </Field>
            <Field as="select" id="goal-money-currency" label="Currency" value={moneyCurrency} onChange={(event) => setMoneyCurrency(event.target.value as Currency)}>
              {CURRENCIES.map((one) => <option key={one}>{one}</option>)}
            </Field>
          </div>
        )}
        {type === "workout_weeks" && (
          <Field as="select" id="goal-per-week" label="A week counts with" value={perWeek} onChange={(event) => setPerWeek(Number(event.target.value))}>
            {[1, 2, 3, 4, 5, 6, 7].map((count) => <option key={count} value={count}>{count === 1 ? "1 workout" : `${count} workouts`}</option>)}
          </Field>
        )}

        {!countless && (
          <Field id="goal-target" label={`${TARGET_LABELS[type]}${type === "pnl" ? `, ${pnlCurrency}` : type === "saved" || type === "profit" ? `, ${moneyCurrency}` : ""}`} figure inputMode="decimal" maxLength={14} autoComplete="off" placeholder={type === "pnl" || type === "saved" || type === "profit" ? "1000" : "12"} value={target} onChange={(event) => setTarget(event.target.value)} />
        )}
        {mayRepeat && (
          <div className="flex min-h-11 items-center gap-3">
            <span aria-hidden className="flex-1">
              <span className="block font-medium">{repeatLabel}</span>
              <span className="text-small block text-ink-2">The next one is added by itself</span>
            </span>
            <Toggle id="goal-repeats" label={repeatLabel} checked={repeats} onChange={setRepeats} />
          </div>
        )}
        {parents.length > 0 && (
          <Field as="select" id="goal-year-goal" label="Part of" value={parent ?? ""} onChange={(event) => setYearGoalId(event.target.value === "" ? null : Number(event.target.value))}>
            <option value="">None</option>
            {parents.map((goal) => <option key={goal.id} value={goal.id}>{goal.name}, {periodName(goal.period, today)}</option>)}
          </Field>
        )}
      </form>
    </Sheet>
  );
}

/** From a year back to a year ahead, and the one it has. */
function startMonths(month: string, chosen: string): string[] {
  const months = Array.from({ length: 25 }, (_, i) => addMonths(month, i - 12));
  return months.includes(chosen) ? months : [chosen, ...months].sort();
}

type PickItem = { id: number; title: string; note?: string };

/** The open tasks, after those the goal has already: they may be done by now. */
function tasksToPick({ tasks, linkedTasks }: GoalChoices, picked: number[]): PickItem[] {
  const open = tasks.map((task) => ({ id: task.id, title: task.title, note: task.listName }));
  const done = linkedTasks.filter((task) => !tasks.some((one) => one.id === task.id)).map((task) => ({ id: task.id, title: task.title, note: "Done" }));
  const first = open.filter((task) => picked.includes(task.id));
  return [...done, ...first, ...open.filter((task) => !first.includes(task))];
}

/** Any number of things from a list, with a field to search a long one. */
function PickList({ label, items, value, onChange, empty }: { label: string; items: PickItem[]; value: number[]; onChange: (value: number[]) => void; empty: string }) {
  // The order it opened in: picking one doesn't move it from under the finger.
  const [order] = useState(items);
  const [search, setSearch] = useState("");
  const words = search.trim().toLowerCase();
  const shown = order.filter((item) => item.title.toLowerCase().includes(words));
  return (
    <fieldset className="min-w-0">
      <legend className="text-field-label mb-1.5">{label}{value.length > 0 && <span className="mono"> {value.length}</span>}</legend>
      {order.length >= SEARCH_FROM && <input type="search" aria-label={`Search: ${label.toLowerCase()}`} placeholder="Search" value={search} onChange={(event) => setSearch(event.target.value)} className={`${fieldClass} mb-2 appearance-none`} />}
      {shown.length === 0 && <p className="py-2 text-sm text-ink-2">{order.length === 0 ? empty : "Nothing like that."}</p>}
      <ul className="max-h-64 divide-y divide-line overflow-y-auto overscroll-contain">
        {shown.map(({ id, title, note }) => {
          const picked = value.includes(id);
          return (
            <li key={id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={picked}
                onClick={() => onChange(picked ? value.filter((one) => one !== id) : [...value, id])}
                className="flex min-h-13 w-full items-center gap-3 py-2 text-left -outline-offset-2"
              >
                <PickMark picked={picked} />
                <span className="min-w-0 flex-1 wrap-anywhere">{title}{note && <span className="text-small text-ink-2"> · {note}</span>}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
