"use client";

import { useState } from "react";
import { Field } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import type { HabitInput } from "@/server/services/habits";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

type Props = {
  initial?: HabitInput;
  onSubmit: (input: HabitInput) => Promise<{ ok: boolean; error?: string }>;
};

/** The Sheet's primary action submits this form. */
export const HABIT_FORM_ID = "habit-form";

export function HabitForm({ initial, onSubmit }: Props) {
  const [name, setName] = useState(initial?.name ?? "");
  const [emoji, setEmoji] = useState(initial?.emoji ?? "");
  const [type, setType] = useState<"check" | "count">(initial?.type ?? "check");
  const [target, setTarget] = useState(String(initial?.target ?? 1));
  const [unit, setUnit] = useState(initial?.unit ?? "");
  const [schedule, setSchedule] = useState<"daily" | "weekdays">(initial?.schedule ?? "daily");
  const [weekdays, setWeekdays] = useState(initial?.weekdays ?? 127);
  const [reminder, setReminder] = useState(initial?.reminderTime ?? "");
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(undefined);
    const result = await onSubmit({
      name,
      emoji,
      type,
      target: type === "count" ? Number(target) : 1,
      unit: type === "count" && unit.trim() ? unit : null,
      schedule,
      weekdays: schedule === "weekdays" ? weekdays : 127,
      reminderTime: reminder || null,
    });
    setSaving(false);
    if (!result.ok) setError(result.error);
  }

  return (
    <form id={HABIT_FORM_ID} onSubmit={submit} className="space-y-4">
      <Field id="habit-name" label="Name" data-autofocus={!initial || undefined} required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      <Field id="habit-emoji" label="Emoji" maxLength={16} value={emoji} onChange={(e) => setEmoji(e.target.value)} className="w-28" />

      <SegmentedControl
        name="habit-type"
        legend="Type"
        options={[{ value: "check", label: "Tick" }, { value: "count", label: "Count" }]}
        value={type}
        onChange={setType}
      />

      {type === "count" && (
        <div className="flex gap-3">
          <Field id="habit-target" label="Target" type="number" inputMode="numeric" min={1} required value={target} onChange={(e) => setTarget(e.target.value)} className="flex-1" />
          <Field id="habit-unit" label="Unit" maxLength={20} placeholder="glasses" value={unit} onChange={(e) => setUnit(e.target.value)} className="flex-1" />
        </div>
      )}

      <div>
        <SegmentedControl
          name="habit-schedule"
          legend="Schedule"
          options={[{ value: "daily", label: "Every day" }, { value: "weekdays", label: "Some days" }]}
          value={schedule}
          onChange={setSchedule}
        />
        {schedule === "weekdays" && (
          <div className="mt-2 grid grid-cols-7 gap-1">
            {DAYS.map((day, bit) => {
              const on = (weekdays & (1 << bit)) !== 0;
              return (
                <button
                  key={day}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setWeekdays(weekdays ^ (1 << bit))}
                  className={`text-small min-h-11 rounded-control ${on ? "bg-accent font-semibold text-on-accent" : "bg-raised"}`}
                >
                  {day}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex items-end gap-2">
        <Field id="habit-reminder" label="Reminder" type="time" value={reminder} onChange={(e) => setReminder(e.target.value)} className="flex-1" />
        {reminder && (
          <button type="button" onClick={() => setReminder("")} className="text-body min-h-11 shrink-0 rounded-control px-4 text-accent-text">
            Clear
          </button>
        )}
      </div>

      {error && <p role="alert" className="text-control text-danger">{error}</p>}
    </form>
  );
}
