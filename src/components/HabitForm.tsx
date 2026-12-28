"use client";

import { useState, type ReactNode } from "react";
import { Field, FieldError, fieldClass } from "@/components/Field";
import { BookField } from "@/components/Reading";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { TickMark } from "@/components/Tick";
import { Toggle } from "@/components/Toggle";
import { useToast } from "@/components/Toast";
import { WeekdayPicker } from "@/components/WeekdayPicker";
import { ALL_WEEKDAYS, canShareStreak, scheduleLabel, type HabitRule, type LinkChoice } from "@/lib/habits";
import { HEALTH_INFO, HEALTH_METRICS, healthGoal, type HealthMetric } from "@/lib/health";
import { createHabit, deleteHabit, updateHabit } from "@/server/actions/habits";
import type { HabitInput, HabitSummary } from "@/server/services/habits";

/** The Sheet's primary action submits this form. */
const HABIT_FORM_ID = "habit-form";
const DEFAULT_REMINDER = "09:00";

export type HabitDraft = Omit<Partial<HabitInput>, "sharesStreakWith"> & { book?: HabitSummary["book"]; sharesStreakWith?: HabitSummary["sharesStreakWith"] };

type Props = {
  initial?: HabitDraft;
  /** Habits it could share its streak with. */
  linkable: LinkChoice[];
  /** Puts the cursor in the name. */
  autoFocus?: boolean;
  onSubmit: (input: HabitInput) => Promise<{ ok: boolean; error?: string }>;
};

function HabitForm({ initial, linkable, autoFocus, onSubmit }: Props) {
  const [name, setName] = useState(initial?.name ?? "");
  const [emoji, setEmoji] = useState(initial?.emoji ?? "");
  const [type, setType] = useState<HabitRule["type"]>(initial?.type ?? "check");
  const [target, setTarget] = useState(String(initial?.target ?? 1));
  const [unit, setUnit] = useState(initial?.unit ?? "");
  const [schedule, setSchedule] = useState<HabitRule["schedule"]>(initial?.schedule ?? "daily");
  const [weekdays, setWeekdays] = useState(initial?.schedule === "weekdays" ? (initial.weekdays ?? ALL_WEEKDAYS) : ALL_WEEKDAYS);
  const [perWeek, setPerWeek] = useState(String(initial?.perWeek ?? 3));
  const [bookId, setBookId] = useState(initial?.book?.id ?? null);
  const [linkedTo, setLinkedTo] = useState(initial?.sharesStreakWith?.[0]?.id ?? null);
  const [reminderOn, setReminderOn] = useState(Boolean(initial?.reminderTime));
  const [reminder, setReminder] = useState(initial?.reminderTime ?? DEFAULT_REMINDER);
  const [healthOn, setHealthOn] = useState(Boolean(initial?.healthMetric));
  const [metric, setMetric] = useState<HealthMetric>(initial?.healthMetric ?? "steps");
  const [threshold, setThreshold] = useState(String(initial?.healthThreshold ?? HEALTH_INFO.steps.suggested));
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  const isCount = type === "count";
  const isTimed = type === "duration";
  const isQuit = type === "quit";
  const someDays = schedule === "weekdays";
  const weekly = schedule === "weekly";
  const canLink = canShareStreak({ type, schedule });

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
      bookId: isQuit ? null : bookId,
      sharesStreakWith: canLink ? linkedTo : null,
    });
    setSaving(false);
    if (!result.ok) setError(result.error);
  }

  const amount = Number(target || 0).toLocaleString("en-GB");
  const progress = isQuit
    ? "Counts the days since a slip"
    : healthOn && Number(threshold) > 0
      ? `Ticks itself at ${healthGoal(metric, Number(threshold))}`
      : isCount
        ? `0 of ${amount} ${unit}`.trim()
        : isTimed
          ? `0 of ${amount} min`
          : someDays && weekdays === 0
            ? "Pick at least one day"
            : scheduleLabel({ schedule, weekdays, perWeek: Number(perWeek) || 3 });

  return (
    <form id={HABIT_FORM_ID} onSubmit={submit} className="flex flex-col gap-4">
      <div className="grid grid-cols-[4rem_1fr] gap-3">
        <Field id="habit-emoji" label="Emoji" maxLength={16} autoComplete="off" value={emoji} onChange={(e) => setEmoji(e.target.value)} className="[&_input]:px-0 [&_input]:text-center" />
        <Field id="habit-name" label="Name" strong data-autofocus={autoFocus || undefined} required maxLength={60} placeholder="Read, stretch, call home…" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <SegmentedControl
        name="habit-type"
        legend="Type"
        hideLegend
        options={[
          { value: "check", label: "Tick once" },
          { value: "count", label: "Count" },
          { value: "duration", label: "Timed" },
          { value: "quit", label: "Quit" },
        ]}
        value={type}
        onChange={pickType}
      />
      {isCount && (
        <div className="grid grid-cols-2 gap-3">
          <Field id="habit-target" label="Target" type="number" inputMode="numeric" figure min={1} max={10_000} required value={target} onChange={(e) => setTarget(e.target.value)} />
          <Field id="habit-unit" label="Unit" maxLength={20} placeholder="glasses" value={unit} onChange={(e) => setUnit(e.target.value)} />
        </div>
      )}
      {isTimed && <Field id="habit-target" label="Minutes a day" type="number" inputMode="numeric" figure min={1} max={600} required value={target} onChange={(e) => setTarget(e.target.value)} />}
      {isQuit && <p className="text-sm text-ink-2">No daily tick. Log a slip when it happens.</p>}

      {!isQuit && (
        <>
          <div className="flex flex-col gap-3">
            <SegmentedControl
              name="habit-schedule"
              legend="How often"
              options={[{ value: "daily", label: "Every day" }, { value: "weekdays", label: "Some days" }, { value: "weekly", label: "Times a week" }]}
              value={schedule}
              onChange={setSchedule}
            />
            {schedule === "weekdays" && <WeekdayPicker value={weekdays} onToggle={(bit) => setWeekdays(weekdays ^ (1 << bit))} />}
            {weekly && <Field id="habit-per-week" label="Days a week" type="number" inputMode="numeric" figure min={1} max={6} required value={perWeek} onChange={(e) => setPerWeek(e.target.value)} />}
          </div>

          {canLink && linkable.length > 0 && (
            <div>
              <Field as="select" id="habit-linked" label="Shares its streak with" value={linkedTo ?? ""} onChange={(e) => setLinkedTo(e.target.value === "" ? null : Number(e.target.value))}>
                <option value="">No other habit</option>
                {linkable.map((choice) => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
              </Field>
              {linkedTo !== null && <p className="text-small mt-1.5 text-ink-2">Doing either keeps the streak. Each counts its own days.</p>}
            </div>
          )}

          <div className="flex flex-col gap-3">
            <SwitchRow title="Tick from Apple Health" note={healthOn ? "Your own ticks always win" : "Ticks itself at a goal"}>
              <Toggle id="habit-health-on" label="Tick from Apple Health" checked={healthOn} onChange={setHealthOn} />
            </SwitchRow>
            {healthOn && (
              <>
                <SegmentedControl name="habit-health-metric" legend="Health metric" hideLegend options={HEALTH_METRICS.map((value) => ({ value, label: HEALTH_INFO[value].label }))} value={metric} onChange={pickMetric} />
                <Field id="habit-health-threshold" label="At least" type="number" inputMode="numeric" figure min={1} max={HEALTH_INFO[metric].max} required value={threshold} onChange={(e) => setThreshold(e.target.value)} />
              </>
            )}
            <SwitchRow title="Reminder" note={reminderOn ? undefined : "Off"}>
              {reminderOn && <input id="habit-reminder" type="time" aria-label="Reminder time" required value={reminder} onChange={(e) => setReminder(e.target.value)} className={`${fieldClass} mono w-28! shrink-0 appearance-none text-center`} />}
              <Toggle id="habit-reminder-on" label="Reminder on" checked={reminderOn} onChange={setReminderOn} />
            </SwitchRow>
            <BookField id="habit-book" value={bookId} linked={initial?.book ?? null} note="Doing it asks what you read." onChange={setBookId} />
          </div>
        </>
      )}

      <div>
        <p className="eyebrow mb-2">On Today it will look like</p>
        <div className="row flex min-h-18 items-center gap-3.5 rounded-row px-4 py-3">
          <TickMark done={false} icon={emoji && <span aria-hidden className="text-sm leading-none">{emoji}</span>} />
          <div className="min-w-0">
            <p className="font-medium wrap-anywhere">{name || "Your habit"}</p>
            <p className="text-small text-ink-2">{progress}</p>
          </div>
        </div>
      </div>

      {error && <FieldError>{error}</FieldError>}
    </form>
  );
}

function SwitchRow({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center gap-3">
      <span aria-hidden className="flex-1">
        <span className="block font-medium">{title}</span>
        {note && <span className="text-small block text-ink-2">{note}</span>}
      </span>
      {children}
    </div>
  );
}

export function NewHabitSheet({ open, initial, linkable, onClose }: { open: boolean; initial?: HabitDraft; linkable: LinkChoice[]; onClose: () => void }) {
  const toast = useToast();
  return (
    <Sheet open={open} onClose={onClose} title="New habit" detent="large" primaryAction={{ label: "Add habit", form: HABIT_FORM_ID }}>
      <HabitForm
        initial={initial}
        linkable={linkable}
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

export function EditHabitSheet({ open, habit, linkable, onClose }: { open: boolean; habit: HabitSummary; linkable: LinkChoice[]; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Edit habit" detent="large" primaryAction={{ label: "Save", form: HABIT_FORM_ID }}>
      <HabitForm
        initial={habit}
        linkable={linkable}
        onSubmit={async (input) => {
          const result = await updateHabit(habit.id, input);
          if (result.ok) onClose();
          return result;
        }}
      />
    </Sheet>
  );
}
