"use client";

import { X } from "lucide-react";
import { startTransition, useOptimistic } from "react";
import { IconButton } from "@/components/IconButton";
import { ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { useToast } from "@/components/Toast";
import { Toggle } from "@/components/Toggle";
import { instantParts, relativeDay, shortDate } from "@/lib/dates";
import { CYCLE_MINUTES, SLEEP_DEFAULTS, formatSleep } from "@/lib/sleep";
import { updateSettings } from "@/server/actions/settings";
import { setWakeTime } from "@/server/actions/sleep";
import type { AlarmItem, SleepSettings, WakeWeek } from "@/server/services/sleep";
import { Row, Section } from "../../settings/ui";

type Props = { today: string; week: WakeWeek; settings: SleepSettings; alarms: AlarmItem[] };

const FALL_ASLEEP_OPTIONS = [0, 5, 10, 15, 20, 30, 45, 60, 90, 120];
const ALLOWANCE_OPTIONS = [0, 5, 10, 15, 20, 30, 45, 60];

const timeInputClass =
  "mono h-11 appearance-none rounded-control bg-transparent px-2 text-base text-ink-2 hover:bg-raised desk:text-sm [&::-webkit-calendar-picker-indicator]:hidden";
const selectClass = "mono h-11 appearance-none rounded-control bg-transparent px-2 text-right text-base text-ink-2 hover:bg-raised desk:text-sm";

/** Sleep (Track): this week's wake-up times, the bedtime settings and the last alarms. */
export function SleepView({ today, week, settings, alarms }: Props) {
  const toast = useToast();
  const [days, setDay] = useOptimistic(week.days, (state, change: { date: string; time: string | null }) =>
    state.map((day) => (day.date === change.date ? { ...day, time: change.time, wake: change.time ?? settings.wakeDefault } : day)),
  );
  const [current, setCurrent] = useOptimistic(settings, (state, patch: Partial<SleepSettings>) => ({ ...state, ...patch }));

  function changeDay(date: string, time: string | null) {
    startTransition(async () => {
      setDay({ date, time });
      const result = await setWakeTime(date, time);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  function save(patch: Partial<SleepSettings>) {
    startTransition(async () => {
      setCurrent(patch);
      const result = await updateSettings({
        ...("wakeDefault" in patch && { sleepWakeDefault: patch.wakeDefault }),
        ...(patch.fallAsleepMin !== undefined && { sleepFallAsleepMin: patch.fallAsleepMin }),
        ...(patch.allowanceMin !== undefined && { sleepAllowanceMin: patch.allowanceMin }),
      });
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  return (
    <div className="space-y-6 desk:max-w-2xl">
      <PageHeader title="Sleep" back={{ href: "/track", label: "Track" }} />

      <Section title="Wake-up times this week" note={current.wakeDefault ? `Days without their own time use ${current.wakeDefault}.` : "Days without their own time have none: the bedtime Shortcut asks for one."}>
        {days.map((day) => {
          const label = day.date === today || day.date === week.next.date ? `${relativeDay(day.date, today)} · ${shortDate(day.date)}` : shortDate(day.date);
          return (
            <Row key={day.date}>
              <span className="flex-1">
                <span aria-hidden>{label}</span>
                {day.time === null && <span className="text-small block text-ink-2">{current.wakeDefault ? `Default ${current.wakeDefault}` : "Not set"}</span>}
              </span>
              <input
                type="time"
                aria-label={`Wake-up time, ${shortDate(day.date)}`}
                value={day.time ?? ""}
                onChange={(e) => e.target.value && changeDay(day.date, e.target.value)}
                className={timeInputClass}
              />
              {day.time !== null ? (
                <IconButton label={`Clear ${shortDate(day.date)}`} onClick={() => changeDay(day.date, null)} icon={<X aria-hidden strokeWidth={1.75} className="size-5" />} />
              ) : (
                <span aria-hidden className="size-11 shrink-0" />
              )}
            </Row>
          );
        })}
      </Section>

      <Section title="Bedtime" note={`The alarm goes off between ${CYCLE_MINUTES}-minute sleep cycles: as many as fit before your wake-up time, or up to the allowance after it.`}>
        <Row>
          <span aria-hidden className="flex-1">Default wake-up</span>
          {current.wakeDefault && (
            <input
              type="time"
              aria-label="Default wake-up time"
              value={current.wakeDefault}
              onChange={(e) => e.target.value && save({ wakeDefault: e.target.value })}
              className={timeInputClass}
            />
          )}
          <Toggle id="wake-default" label="Default wake-up" checked={current.wakeDefault !== null} onChange={(on) => save({ wakeDefault: on ? SLEEP_DEFAULTS.wake : null })} />
        </Row>
        <MinutesRow label="Time to fall asleep" value={current.fallAsleepMin} options={FALL_ASLEEP_OPTIONS} onChange={(fallAsleepMin) => save({ fallAsleepMin })} />
        <MinutesRow label="Allowance after wake-up" value={current.allowanceMin} options={ALLOWANCE_OPTIONS} onChange={(allowanceMin) => save({ allowanceMin })} />
      </Section>

      <Section title="Last alarms" note={alarms.length === 0 ? "The bedtime Shortcut logs each alarm it sets." : undefined}>
        {alarms.length === 0 ? (
          <Row>
            <span className="text-ink-2">None yet</span>
          </Row>
        ) : (
          alarms.map((alarm) => (
            <ListRow
              key={alarm.id}
              title={<span className="mono">{alarm.alarmTime}</span>}
              subtitle={`${shortDate(alarm.alarmDate)} · ${alarm.cycles === 0 ? "under one cycle" : `${alarm.cycles} ${alarm.cycles === 1 ? "cycle" : "cycles"}, ${formatSleep(alarm.cycles * CYCLE_MINUTES)}`}`}
              after={<span className="text-small text-ink-3">Set {instantParts(alarm.setAt).time}</span>}
            />
          ))
        )}
      </Section>
    </div>
  );
}

function MinutesRow({ label, value, options, onChange }: { label: string; value: number; options: number[]; onChange: (value: number) => void }) {
  const choices = options.includes(value) ? options : [...options, value].sort((a, b) => a - b);
  const id = label.toLowerCase().replaceAll(" ", "-");
  return (
    <Row>
      <label htmlFor={id} className="flex-1">{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(Number(e.target.value))} className={selectClass}>
        {choices.map((minutes) => (
          <option key={minutes} value={minutes}>
            {minutes} min
          </option>
        ))}
      </select>
    </Row>
  );
}
