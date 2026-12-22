"use client";

import { fieldClass, timeClass } from "@/components/Field";
import { ListGroup } from "@/components/ListGroup";
import { SegmentedControl } from "@/components/SegmentedControl";
import type { AppSettings } from "@/server/services/settings";
import { Row, RowLabel } from "./ui";
import { useSettings } from "./useSettings";

const pick = `${fieldClass} mono min-h-11! w-24! shrink-0 appearance-none px-0! text-center text-control [text-align-last:center] [&::-webkit-calendar-picker-indicator]:hidden`;

/** The times and the day the whole app counts by. */
export function GeneralSection({ settings }: { settings: AppSettings }) {
  const { current, save } = useSettings(settings);
  return (
    <ListGroup label="Your day">
      <Row>
        <RowLabel htmlFor="day-end" title="Day ends at" note="Ticks after midnight still count for the day before" />
        <select id="day-end" value={current.dayEndHour} onChange={(e) => save({ dayEndHour: Number(e.target.value) })} className={pick}>
          {[0, 1, 2, 3, 4, 5, 6].map((h) => (
            <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>
          ))}
        </select>
      </Row>
      <Row>
        <RowLabel htmlFor="trading-open" title="New York usually opens at" note="Dublin time, adjusted for you when the clocks differ" />
        <input id="trading-open" type="time" value={current.tradingOpenTime} onChange={(e) => e.target.value && save({ tradingOpenTime: e.target.value })} className={timeClass} />
      </Row>
      <Row className="max-desk:flex-col max-desk:items-stretch!">
        <RowLabel title="Week starts on" />
        <SegmentedControl
          name="week-start"
          legend="Week starts on"
          hideLegend
          options={[{ value: "monday", label: "Monday" }, { value: "sunday", label: "Sunday" }]}
          value={current.weekStart}
          onChange={(weekStart) => save({ weekStart })}
          className="desk:w-56"
        />
      </Row>
    </ListGroup>
  );
}
