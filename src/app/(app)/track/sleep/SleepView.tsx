"use client";

import { X } from "lucide-react";
import { startTransition, useOptimistic, useState } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { timeClass } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { useToast } from "@/components/Toast";
import { Toggle } from "@/components/Toggle";
import { instantParts, relativeDay, shortDate, weekdayName } from "@/lib/dates";
import { CYCLE_MINUTES, SLEEP_DEFAULTS, formatSleep } from "@/lib/sleep";
import { sleepBy } from "@/lib/your-day";
import { updateSettings } from "@/server/actions/settings";
import { setWakeTime } from "@/server/actions/sleep";
import type { AlarmItem, SleepSettings, WakeDay, WakeWeek } from "@/server/services/sleep";
import { WakeSheet } from "../../cockpit/Wake";
import { Row, RowLabel } from "../../settings/ui";

type Props = { today: string; week: WakeWeek; wakeClass: string | null; settings: SleepSettings; alarms: AlarmItem[] };

const FALL_ASLEEP_OPTIONS = [0, 5, 10, 15, 20, 30, 45, 60, 90, 120];
const ALLOWANCE_OPTIONS = [0, 5, 10, 15, 20, 30, 45, 60];
/** What "Sleep by" is worked out for. */
const CYCLES = 5;


/** Sleep: the next wake-up big, this week by time, what the alarm goes by, and the last alarms. */
export function SleepView({ today, week, wakeClass, settings, alarms }: Props) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [days, setDay] = useOptimistic(week.days, (state, change: { date: string; time: string | null }) =>
    state.map((day) => (day.date === change.date ? { ...day, time: change.time, wake: change.time ?? settings.wakeDefault } : day)),
  );
  const [current, setCurrent] = useOptimistic(settings, (state, patch: Partial<SleepSettings>) => ({ ...state, ...patch }));
  const next = days.find((day) => day.date === week.next.date) ?? week.next;
  const nextDay = relativeDay(next.date, today);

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
    <div className="flex flex-col gap-6">
      <PageHeader title="Sleep" back={{ href: "/track", label: "Track" }} />

      <div className="flex flex-col gap-6 desk:grid desk:grid-cols-2 desk:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          <Card as="section" hero aria-label="Next wake-up" className="flex items-end justify-between gap-3 p-5 desk:p-8">
            <div>
              <h2 className="eyebrow">Up {nextDay.toLowerCase()}</h2>
              <p className="mono my-1 text-[3.75rem] font-medium leading-tight desk:text-[4.75rem]">{next.wake ?? "--:--"}</p>
              <p className="text-small text-ink-2">
                {next.wake ? <>Sleep by <span className="mono">{sleepBy(next.wake, current.fallAsleepMin, CYCLES)}</span> for {CYCLES} cycles</> : "No time set yet"}
              </p>
            </div>
            <Button variant="quiet" size="small" onClick={() => setEditing(true)} className="mb-6">{next.wake ? "Change" : "Set a time"}</Button>
          </Card>

          <Section label="Wake-up times this week" title="This week">
            <div className="glass rounded-panel px-4 pb-1 pt-5">
              <WakeChart days={days} next={next.date} />
              <ul className="mt-3 flex flex-col divide-y divide-line">
                {days.map((day) => (
                  <li key={day.date} className="flex min-h-14 items-center gap-2.5">
                    <span className={`flex-1 font-medium ${day.date < today ? "text-ink-2" : ""}`}>{weekdayName(day.date).slice(0, 3)} {Number(day.date.slice(8))}</span>
                    {day.time !== null ? (
                      <>
                        <Badge>Own</Badge>
                        <IconButton variant="plain" label={`Clear ${shortDate(day.date)}`} onClick={() => changeDay(day.date, null)} icon={<X aria-hidden strokeWidth={1.8} className="size-4.5" />} className="-mx-2 text-ink-2!" />
                      </>
                    ) : day.wake ? (
                      <Badge>Default</Badge>
                    ) : (
                      <Badge tone="dashed">Not set</Badge>
                    )}
                    <input type="time" aria-label={`Wake-up time, ${shortDate(day.date)}`} value={day.wake ?? ""} onChange={(e) => e.target.value && changeDay(day.date, e.target.value)} className={timeClass} />
                  </li>
                ))}
              </ul>
            </div>
          </Section>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <Section label="Bedtime" title="How it works it out">
            <ListGroup label="Bedtime">
              <Row>
                <RowLabel title="Default wake-up" note={current.wakeDefault ? undefined : "Off: the Shortcut asks for a time"} />
                {current.wakeDefault && (
                  <input type="time" aria-label="Default wake-up time" value={current.wakeDefault} onChange={(e) => e.target.value && save({ wakeDefault: e.target.value })} className={timeClass} />
                )}
                <Toggle id="wake-default" label="Default wake-up" checked={current.wakeDefault !== null} onChange={(on) => save({ wakeDefault: on ? SLEEP_DEFAULTS.wake : null })} />
              </Row>
              <MinutesRow id="fall-asleep" label="Time to fall asleep" value={current.fallAsleepMin} options={FALL_ASLEEP_OPTIONS} onChange={(fallAsleepMin) => save({ fallAsleepMin })} />
              <MinutesRow id="allowance" label="Allowance" note="Minutes it may go over your time" value={current.allowanceMin} options={ALLOWANCE_OPTIONS} onChange={(allowanceMin) => save({ allowanceMin })} />
            </ListGroup>
          </Section>

          <Section label="Last alarms">
            {alarms.length === 0 ? (
              <p className="glass rounded-panel p-5 text-sm text-ink-2">None yet. They appear after you tap the Bedtime Shortcut.</p>
            ) : (
              <ListGroup label="Last alarms">
                {alarms.map((alarm) => (
                  <ListRow
                    key={alarm.id}
                    leading={<span className="figure-sm">{alarm.alarmTime}</span>}
                    title={alarm.cycles === 0 ? "Under one cycle" : `${alarm.cycles} ${alarm.cycles === 1 ? "cycle" : "cycles"}`}
                    subtitle={<>Set {shortDate(instantParts(alarm.setAt).date)}, <span className="mono text-xs">{instantParts(alarm.setAt).time}</span></>}
                    after={alarm.cycles > 0 && <span className="text-small text-ink-2">{formatSleep(alarm.cycles * CYCLE_MINUTES)}</span>}
                  />
                ))}
              </ListGroup>
            )}
          </Section>
        </div>
      </div>

      <WakeSheet wake={next} wakeDefault={current.wakeDefault} wakeClass={wakeClass} day={nextDay} open={editing} onClose={() => setEditing(false)} />
    </div>
  );
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const CHART_HEIGHT = 96;

/** The week as dots by time, earlier ones higher: filled for a day's own time, hollow for the default, the accent for what's next. */
function WakeChart({ days, next }: { days: WakeDay[]; next: string }) {
  const set = days.filter((day) => day.wake !== null).map((day) => minutesOf(day.wake!));
  if (set.length === 0) return null;
  // At least three hours of room, so half an hour never looks like a lot.
  const middle = (Math.min(...set) + Math.max(...set)) / 2;
  const span = Math.max(180, Math.max(...set) - Math.min(...set));
  const place = (time: string) => ((minutesOf(time) - middle) / span + 0.5) * CHART_HEIGHT;
  const label = `Wake-up times: ${days.map((day) => `${weekdayName(day.date)} ${day.wake ?? "not set"}`).join(", ")}`;
  return (
    <div role="img" aria-label={label} className="grid grid-cols-7">
      {days.map((day) => {
        const top = day.wake === null ? null : place(day.wake);
        const look = day.date === next ? "bg-accent ring-4 ring-accent-soft" : day.time !== null ? "bg-ink" : "border-2 border-ink bg-ground";
        return (
          <div key={day.date} className="flex flex-col items-center gap-1">
            <div className="relative w-full" style={{ height: CHART_HEIGHT + 32 }}>
              {top !== null && (
                <>
                  <span className="absolute bottom-0 left-1/2 w-px bg-line" style={{ top: top + 26 }} />
                  <span className="mono absolute inset-x-0 text-center text-[0.6875rem]" style={{ top }}>{day.wake}</span>
                  <span className={`absolute left-1/2 size-3 -translate-x-1/2 rounded-full ${look}`} style={{ top: top + 18 }} />
                </>
              )}
            </div>
            <span className="text-tick text-ink-2">{weekdayName(day.date)[0]}</span>
          </div>
        );
      })}
    </div>
  );
}

function MinutesRow({ id, label, note, value, options, onChange }: { id: string; label: string; note?: string; value: number; options: number[]; onChange: (value: number) => void }) {
  const choices = options.includes(value) ? options : [...options, value].sort((a, b) => a - b);
  return (
    <Row>
      <RowLabel htmlFor={id} title={label} note={note} />
      <select id={id} value={value} onChange={(e) => onChange(Number(e.target.value))} className={timeClass}>
        {choices.map((minutes) => (
          <option key={minutes} value={minutes}>
            {minutes} min
          </option>
        ))}
      </select>
    </Row>
  );
}
