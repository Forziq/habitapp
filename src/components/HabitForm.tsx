"use client";

import { useState } from "react";
import { Chip } from "@/components/Chip";
import { Field, FieldError, fieldClass } from "@/components/Field";
import { Ring } from "@/components/Ring";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { Toggle } from "@/components/Toggle";
import { useToast } from "@/components/Toast";
import { useIsDesktop } from "@/components/useIsDesktop";
import { DAYS, WeekdayPicker } from "@/components/WeekdayPicker";
import { ALL_WEEKDAYS, scheduleLabel, type HabitRule } from "@/lib/habits";
import { HEALTH_INFO, HEALTH_METRICS, healthGoal, type HealthMetric } from "@/lib/health";
import { createHabit, deleteHabit, updateHabit } from "@/server/actions/habits";
import type { HabitInput, HabitSummary } from "@/server/services/habits";

/** The Sheet's primary action submits this form. */
const HABIT_FORM_ID = "habit-form";
const DEFAULT_REMINDER = "09:00";

export type HabitDraft = Partial<HabitInput>;

type Props = {
  initial?: HabitDraft;
  /** Puts the cursor in the name. */
  autoFocus?: boolean;
  onSubmit: (input: HabitInput) => Promise<{ ok: boolean; error?: string }>;
};

function HabitForm({ initial, autoFocus, onSubmit }: Props) {
  const [name, setName] = useState(initial?.name ?? "");
  const [emoji, setEmoji] = useState(initial?.emoji ?? "");
  const [type, setType] = useState<HabitRule["type"]>(initial?.type ?? "check");
  const [target, setTarget] = useState(String(initial?.target ?? 1));
  const [unit, setUnit] = useState(initial?.unit ?? "");
  const [schedule, setSchedule] = useState<HabitRule["schedule"]>(initial?.schedule ?? "daily");
  const [weekdays, setWeekdays] = useState(initial?.schedule === "weekdays" ? (initial.weekdays ?? ALL_WEEKDAYS) : ALL_WEEKDAYS);
  const [perWeek, setPerWeek] = useState(String(initial?.perWeek ?? 3));
  const [reminderOn, setReminderOn] = useState(Boolean(initial?.reminderTime));
  const [reminder, setReminder] = useState(initial?.reminderTime ?? DEFAULT_REMINDER);
  const [healthOn, setHealthOn] = useState(Boolean(initial?.healthMetric));
  const [metric, setMetric] = useState<HealthMetric>(initial?.healthMetric ?? "steps");
  const [threshold, setThreshold] = useState(String(initial?.healthThreshold ?? HEALTH_INFO.steps.suggested));
  const desktop = useIsDesktop();
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  const isCount = type === "count";
  const isTimed = type === "duration";
  const isQuit = type === "quit";
  const someDays = schedule === "weekdays";
  const weekly = schedule === "weekly";

  /** A new timed habit starts at 30 minutes rather than 1. */
  function pickType(next: HabitRule["type"]) {
    if (next === "duration" && type !== "duration" && Number(target) <= 1) setTarget("30");
    setType(next);
  }

  /** Each metric starts from a goal that makes sense for it. */
  function pickMetric(next: HealthMetric) {
    if (next !== metric) setThreshold(String(HEALTH_INFO[next].suggested));
    setMetric(next);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(undefined);
    const result = await onSubmit({
      name,
      emoji,
      type,
      target: isCount || isTimed ? Number(target) : 1,
      unit: isCount && unit.trim() ? unit : null,
      schedule: isQuit ? "daily" : schedule,
      weekdays: someDays ? weekdays : ALL_WEEKDAYS,
      perWeek: Number(perWeek) || 3,
      reminderTime: !isQuit && reminderOn && reminder ? reminder : null,
      healthMetric: !isQuit && healthOn ? metric : null,
      healthThreshold: !isQuit && healthOn ? Number(threshold) : null,
    });
    setSaving(false);
    if (!result.ok) setError(result.error);
  }

  /** On desktop the days sit next to "Every day", so picking one starts from just that day. */
  function pickDay(bit: number) {
    if (someDays) setWeekdays(weekdays ^ (1 << bit));
    else {
      setSchedule("weekdays");
      setWeekdays(1 << bit);
    }
  }

  const amount = Number(target || 0).toLocaleString("en-GB");
  const progress = isQuit ? "0 days since a slip" : isCount ? `0 / ${amount} ${unit}`.trim() : isTimed ? `0 / ${amount} min` : "Tick once";
  const when = isQuit ? "No ticks, only slips" : someDays && weekdays === 0 ? "Pick at least one day" : scheduleLabel({ schedule, weekdays, perWeek: Number(perWeek) || 3 });

  return (
    <form id={HABIT_FORM_ID} onSubmit={submit} className="space-y-3.5 desk:space-y-4">
      <div className="grid grid-cols-[3.75rem_1fr] gap-2.5 desk:gap-3">
        <Field id="habit-emoji" label="Emoji" maxLength={16} autoComplete="off" value={emoji} onChange={(e) => setEmoji(e.target.value)} className="[&_input]:px-0 [&_input]:text-center" />
        <Field id="habit-name" label="Name" strong data-autofocus={autoFocus || undefined} required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      </div>

      <div className="grid grid-cols-2 gap-x-2.5 gap-y-3.5 desk:grid-cols-3 desk:gap-x-3">
        <SegmentedControl
          name="habit-type"
          legend="Type"
          options={[
            { value: "check", label: "Tick once" },
            { value: "count", label: "Count" },
            { value: "duration", label: "Timed" },
            { value: "quit", label: "Quit" },
          ]}
          value={type}
          onChange={pickType}
          className="col-span-2 desk:col-span-3"
        />
        {isCount && (
          <>
            <Field id="habit-target" label="Target" type="number" inputMode="numeric" figure min={1} max={10_000} required value={target} onChange={(e) => setTarget(e.target.value)} className="fade-in" />
            <Field id="habit-unit" label="Unit" maxLength={20} placeholder="glasses" value={unit} onChange={(e) => setUnit(e.target.value)} className="fade-in" />
          </>
        )}
        {isTimed && (
          <Field id="habit-target" label="Minutes a day" type="number" inputMode="numeric" figure min={1} max={600} required value={target} onChange={(e) => setTarget(e.target.value)} className="fade-in" />
        )}
        {isQuit && <p className="text-small col-span-2 text-ink-2 desk:col-span-3">No daily tick. Log a slip when it happens; the habit counts the days since.</p>}
      </div>

      {!isQuit && (
        <div>
          <div className="desk:hidden">
            <SegmentedControl
              name="habit-schedule"
              legend="Schedule"
              options={[{ value: "daily", label: "Every day" }, { value: "weekdays", label: "Some days" }, { value: "weekly", label: "A week" }]}
              value={schedule}
              onChange={setSchedule}
            />
            {someDays && (
              <div className="mt-2.5">
                <WeekdayPicker value={weekdays} onToggle={pickDay} />
              </div>
            )}
          </div>
          <fieldset className="max-desk:hidden">
            <legend className="text-label text-ink-3">Schedule</legend>
            <div className="mt-0.5 flex flex-wrap gap-1.5">
              <Chip kind="choice" selected={schedule === "daily"} onClick={() => setSchedule("daily")}>Every day</Chip>
              {DAYS.map((day, bit) => (
                <Chip key={day} kind="choice" selected={someDays && (weekdays & (1 << bit)) !== 0} onClick={() => pickDay(bit)}>
                  {day.slice(0, 3)}
                </Chip>
              ))}
              <Chip kind="choice" selected={weekly} onClick={() => setSchedule("weekly")}>Times a week</Chip>
            </div>
          </fieldset>
          {weekly && (
            <div className="fade-in mt-2.5 flex min-h-11 items-center gap-3">
              <label htmlFor="habit-per-week" className="flex-1">Days a week</label>
              <input
                id="habit-per-week"
                type="number"
                inputMode="numeric"
                min={1}
                max={6}
                required
                value={perWeek}
                onChange={(e) => setPerWeek(e.target.value)}
                className={`${fieldClass} mono w-20! text-center`}
              />
            </div>
          )}
        </div>
      )}

      {!isQuit && (
        <div>
          <div className="flex min-h-11 items-center gap-3">
            <span aria-hidden className="flex-1">Tick from Apple Health</span>
            <Toggle id="habit-health-on" label="Tick from Apple Health" checked={healthOn} onChange={setHealthOn} />
          </div>
          {healthOn && (
            <div className="fade-in mt-2.5 grid grid-cols-[1fr_7.5rem] items-end gap-2.5 desk:gap-3">
              <SegmentedControl
                name="habit-health-metric"
                legend="Health metric"
                hideLegend
                options={HEALTH_METRICS.map((value) => ({ value, label: HEALTH_INFO[value].label }))}
                value={metric}
                onChange={pickMetric}
                className="col-span-2"
              />
              <p className="text-small text-ink-2">
                Done once your iPhone sends {Number(threshold) > 0 ? healthGoal(metric, Number(threshold)) : "the goal"}. Your own ticks always win.
              </p>
              <Field
                id="habit-health-threshold"
                label="At least"
                type="number"
                inputMode="numeric"
                figure
                min={1}
                max={HEALTH_INFO[metric].max}
                required
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
              />
            </div>
          )}
        </div>
      )}

      <div className="grid gap-3.5 desk:grid-cols-2 desk:gap-3">
        <div className={isQuit ? "hidden" : ""}>
          <p className="text-label mb-1.5 text-ink-3 max-desk:hidden">Reminder</p>
          <div className="flex min-h-11 items-center gap-3">
            <span aria-hidden className="flex-1 desk:hidden">Reminder</span>
            {(reminderOn || desktop) && (
              <input
                id="habit-reminder"
                type="time"
                aria-label="Reminder time"
                required
                disabled={!reminderOn}
                value={reminderOn ? reminder : ""}
                onChange={(e) => setReminder(e.target.value)}
                className={`${fieldClass} fade-in mono appearance-none max-desk:w-32!`}
              />
            )}
            <Toggle id="habit-reminder-on" label="Reminder on" checked={reminderOn} onChange={setReminderOn} />
          </div>
        </div>
        <div>
          <p className="text-label mb-1.5 text-ink-3 max-desk:sr-only">Preview</p>
          <div className="flex min-h-11 items-center gap-3 rounded-card border border-line bg-ground p-3 desk:rounded-control desk:px-2.5 desk:py-0">
            <span className="flex desk:-mx-2 desk:scale-[0.55]">
              <Ring value={0} target={1} emoji={emoji} label="Not done" />
            </span>
            <div className="min-w-0">
              <p className="truncate font-medium desk:text-small">{name || "Your habit"}</p>
              <p className="text-data truncate text-ink-2">
                {progress}
                <span className="desk:hidden"> · {when}</span>
              </p>
            </div>
          </div>
        </div>
      </div>

      {error && <FieldError>{error}</FieldError>}
    </form>
  );
}

export function NewHabitSheet({ open, initial, onClose }: { open: boolean; initial?: HabitDraft; onClose: () => void }) {
  const toast = useToast();
  return (
    <Sheet open={open} onClose={onClose} title="New habit" detent="large" primaryAction={{ label: "Add", desktopLabel: "Add habit", form: HABIT_FORM_ID }}>
      <HabitForm
        initial={initial}
        autoFocus={!initial}
        onSubmit={async (input) => {
          const result = await createHabit(input);
          if (!result.ok) return result;
          onClose();
          toast(`${input.name.trim()} added`, {
            action: {
              label: "Undo",
              // Seconds old and without history, so it can go for good.
              onClick: async () => {
                const undone = await deleteHabit(result.data);
                if (!undone.ok) toast(undone.error, { tone: "error" });
              },
            },
          });
          return result;
        }}
      />
    </Sheet>
  );
}

export function EditHabitSheet({ open, habit, onClose }: { open: boolean; habit: HabitSummary; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Edit habit" detent="large" primaryAction={{ label: "Save", form: HABIT_FORM_ID }}>
      <HabitForm
        initial={habit}
        onSubmit={async (input) => {
          const result = await updateHabit(habit.id, input);
          if (result.ok) onClose();
          return result;
        }}
      />
    </Sheet>
  );
}
