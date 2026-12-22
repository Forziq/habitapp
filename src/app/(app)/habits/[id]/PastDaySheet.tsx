"use client";

import { useState } from "react";
import { Field } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { Toggle } from "@/components/Toggle";
import { NOTE_MAX_LENGTH, type HabitDay } from "@/lib/habits";
import type { HabitSummary } from "@/server/services/habits";

const FORM_ID = "past-day-form";

type Props = {
  habit: HabitSummary;
  /** The day to open with, or null while closed. */
  date: string | null;
  /** The days that can be changed, oldest first. */
  days: HabitDay[];
  today: string;
  onClose: () => void;
  onSave: (change: DayChange) => void;
};

export type DayChange = { date: string; value: number; skipped: boolean; note: string };

/** Fixes one day: its value, a skip, and its note. */
export function PastDaySheet({ date, onClose, ...form }: Props) {
  return (
    <Sheet open={date !== null} onClose={onClose} title="Change a day" intro={form.habit.name} primaryAction={{ label: "Save", form: FORM_ID }}>
      {date && <PastDayForm key={date} start={date} {...form} />}
    </Sheet>
  );
}

function PastDayForm({ habit, start, days, today, onSave }: Omit<Props, "date" | "onClose"> & { start: string }) {
  const dayOn = (date: string) => days.find((day) => day.date === date);
  const [date, setDate] = useState(start);
  const [value, setValue] = useState(String(dayOn(start)?.value ?? 0));
  const [skipped, setSkipped] = useState(dayOn(start)?.state === "skipped");
  const [note, setNote] = useState(dayOn(start)?.note ?? "");
  const amount = habit.type === "count" || habit.type === "duration";

  return (
    <form
      id={FORM_ID}
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ date, value: skipped ? 0 : Number(value), skipped, note });
      }}
      className="grid grid-cols-2 gap-x-3 gap-y-4"
    >
      <Field
        id="past-day"
        label="Day"
        type="date"
        figure
        required
        min={days[0].date}
        max={today}
        value={date}
        onChange={(e) => {
          const day = dayOn(e.target.value);
          setDate(e.target.value);
          setValue(String(day?.value ?? 0));
          setSkipped(day?.state === "skipped");
          setNote(day?.note ?? "");
        }}
      />
      {amount ? (
        <Field
          id="past-day-value"
          label={habit.type === "duration" ? "Minutes" : habit.unit || "Amount"}
          disabled={skipped}
          type="number"
          inputMode="numeric"
          figure
          required
          min={0}
          max={100_000}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      ) : (
        <SegmentedControl
          name="past-day-value"
          legend="Was it done?"
          options={[{ value: "0", label: "No" }, { value: "1", label: "Yes" }]}
          value={Number(value) > 0 ? "1" : "0"}
          onChange={setValue}
        />
      )}
      <div className="col-span-2 flex min-h-11 items-center gap-3">
        <span aria-hidden className="flex-1 font-medium">
          Skipped
          <span className="text-small block font-normal text-ink-2">Neither done nor missed. One a week.</span>
        </span>
        <Toggle id="past-day-skipped" label="Skipped, neither done nor missed" checked={skipped} onChange={setSkipped} />
      </div>
      <Field id="past-day-note" label="Note" maxLength={NOTE_MAX_LENGTH} autoComplete="off" placeholder="Optional" value={note} onChange={(e) => setNote(e.target.value)} className="col-span-2" />
    </form>
  );
}
