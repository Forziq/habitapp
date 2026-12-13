"use client";

import { useState } from "react";
import { Field } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import type { HabitDay } from "@/lib/habits";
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
  onSave: (date: string, value: number) => void;
};

/** Fixes one day's value, for a tick that was forgotten. */
export function PastDaySheet({ date, onClose, ...form }: Props) {
  return (
    <Sheet open={date !== null} onClose={onClose} title="Change a day" primaryAction={{ label: "Save", form: FORM_ID }}>
      {date && <PastDayForm key={date} start={date} {...form} />}
    </Sheet>
  );
}

function PastDayForm({ habit, start, days, today, onSave }: Omit<Props, "date" | "onClose"> & { start: string }) {
  const valueOn = (date: string) => days.find((day) => day.date === date)?.value ?? 0;
  const [date, setDate] = useState(start);
  const [value, setValue] = useState(String(valueOn(start)));

  return (
    <form
      id={FORM_ID}
      onSubmit={(e) => {
        e.preventDefault();
        onSave(date, Number(value));
      }}
      className="grid grid-cols-2 gap-x-2.5 gap-y-3.5"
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
          setDate(e.target.value);
          setValue(String(valueOn(e.target.value)));
        }}
      />
      {habit.type === "count" ? (
        <Field
          id="past-day-value"
          label={habit.unit || "Amount"}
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
    </form>
  );
}
