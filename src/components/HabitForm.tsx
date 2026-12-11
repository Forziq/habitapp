"use client";

import { useState } from "react";
import type { HabitInput } from "@/server/actions/habits";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

type Props = {
  initial?: HabitInput;
  onSubmit: (input: HabitInput) => Promise<{ ok: boolean; error?: string }>;
  onCancel: () => void;
};

const field = "min-h-12 w-full rounded-xl border border-separator bg-background px-4";

export function HabitForm({ initial, onSubmit, onCancel }: Props) {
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
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label htmlFor="habit-name" className="mb-1 block text-sm text-muted">Name</label>
        <input id="habit-name" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} className={field} />
      </div>
      <div>
        <label htmlFor="habit-emoji" className="mb-1 block text-sm text-muted">Emoji</label>
        <input id="habit-emoji" maxLength={16} value={emoji} onChange={(e) => setEmoji(e.target.value)} className={`${field} w-24`} />
      </div>

      <fieldset>
        <legend className="mb-1 text-sm text-muted">Type</legend>
        <div className="flex gap-2">
          {([["check", "Tick"], ["count", "Count"]] as const).map(([value, label]) => (
            <label
              key={value}
              className={`flex min-h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ${
                type === value ? "border-accent bg-accent/10 text-accent" : "border-separator"
              }`}
            >
              <input type="radio" name="habit-type" value={value} checked={type === value} onChange={() => setType(value)} className="sr-only" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>

      {type === "count" && (
        <div className="flex gap-3">
          <div className="flex-1">
            <label htmlFor="habit-target" className="mb-1 block text-sm text-muted">Target</label>
            <input id="habit-target" type="number" inputMode="numeric" min={1} required value={target} onChange={(e) => setTarget(e.target.value)} className={field} />
          </div>
          <div className="flex-1">
            <label htmlFor="habit-unit" className="mb-1 block text-sm text-muted">Unit</label>
            <input id="habit-unit" maxLength={20} placeholder="glasses" value={unit} onChange={(e) => setUnit(e.target.value)} className={field} />
          </div>
        </div>
      )}

      <fieldset>
        <legend className="mb-1 text-sm text-muted">Schedule</legend>
        <div className="flex gap-2">
          {([["daily", "Every day"], ["weekdays", "Some days"]] as const).map(([value, label]) => (
            <label
              key={value}
              className={`flex min-h-12 flex-1 cursor-pointer items-center justify-center rounded-xl border has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ${
                schedule === value ? "border-accent bg-accent/10 text-accent" : "border-separator"
              }`}
            >
              <input type="radio" name="habit-schedule" value={value} checked={schedule === value} onChange={() => setSchedule(value)} className="sr-only" />
              {label}
            </label>
          ))}
        </div>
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
                  className={`min-h-12 rounded-xl text-sm ${on ? "bg-accent font-semibold text-white" : "bg-background"}`}
                >
                  {day}
                </button>
              );
            })}
          </div>
        )}
      </fieldset>

      <div>
        <label htmlFor="habit-reminder" className="mb-1 block text-sm text-muted">Reminder</label>
        <div className="flex gap-2">
          <input id="habit-reminder" type="time" value={reminder} onChange={(e) => setReminder(e.target.value)} className={field} />
          {reminder && (
            <button type="button" onClick={() => setReminder("")} className="min-h-12 shrink-0 rounded-xl px-4 text-accent">
              Clear
            </button>
          )}
        </div>
      </div>

      {error && <p role="alert" className="text-sm text-danger">{error}</p>}

      <div className="flex gap-3">
        <button type="button" onClick={onCancel} className="min-h-12 flex-1 rounded-xl bg-background font-medium">
          Cancel
        </button>
        <button type="submit" disabled={saving} className="min-h-12 flex-1 rounded-xl bg-accent font-semibold text-white disabled:opacity-60">
          Save
        </button>
      </div>
    </form>
  );
}
