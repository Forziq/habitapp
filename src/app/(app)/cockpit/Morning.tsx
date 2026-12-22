import type { ReactNode } from "react";
import { CYCLE_MINUTES } from "@/lib/sleep";
import type { ClassOnDay } from "@/server/services/classes";
import type { AlarmItem } from "@/server/services/sleep";
import { Section } from "@/components/Section";

type Props = {
  alarm: AlarmItem | null;
  /** From Apple Health, once the phone has sent it. */
  sleepMinutes: number | null;
  classes: ClassOnDay[];
};

/** "7h 12m" with the units quieter than the figures. */
function sleepFigure(minutes: number): ReactNode {
  const unit = (text: string) => <span className="mr-2 text-[0.5em] text-ink-2">{text}</span>;
  return (
    <>
      {Math.floor(minutes / 60)}{unit("h")}
      {String(minutes % 60).padStart(2, "0")}{unit("m")}
    </>
  );
}

/** Before noon: how the night was, when the alarm was set for and today's classes. */
export function Morning({ alarm, sleepMinutes, classes }: Props) {
  // Without Health, the alarm says how long the night was meant to be.
  const planned = alarm && alarm.cycles > 0 ? alarm.cycles * CYCLE_MINUTES : null;
  const slept = sleepMinutes ?? planned;
  return (
    <Section label="This morning" className="[grid-area:morning]">
      <div className="glass flex flex-1 flex-col justify-center gap-4 rounded-[20px] p-5 desk:rounded-3xl desk:p-7">
        {slept !== null && (
          <p>
            <span className="mono block text-[2.75rem] font-medium leading-12 desk:text-[3.25rem] desk:leading-14">{sleepFigure(slept)}</span>
            <span className="text-small text-ink-2">{sleepMinutes !== null ? "asleep last night, from Apple Health" : "of sleep, going by your alarm"}</span>
          </p>
        )}
        <dl className="flex flex-col gap-2 border-t border-line pt-4 text-[0.9375rem] first:border-t-0 first:pt-0 desk:grid desk:grid-cols-[auto_1fr] desk:gap-x-6">
          {alarm && (
            <Fact term="Alarm">
              <span className="mono text-sm font-medium">{alarm.alarmTime}</span>
              {alarm.cycles > 0 && <span className="text-ink-2"> · {alarm.cycles} {alarm.cycles === 1 ? "cycle" : "cycles"}</span>}
            </Fact>
          )}
          <Fact term="Classes">
            {classes.length === 0 ? (
              <span className="text-ink-2">None today</span>
            ) : (
              <ul className="flex flex-col gap-1">
                {classes.map((one) => (
                  <li key={`${one.classId} ${one.start}`} className="flex gap-2.5">
                    <span className="mono shrink-0 text-sm font-medium leading-5.5">{one.start}</span>
                    <span className="min-w-0 truncate">{one.title}</span>
                    {one.room && <span className="shrink-0 text-ink-2">{one.room}</span>}
                  </li>
                ))}
              </ul>
            )}
          </Fact>
        </dl>
      </div>
    </Section>
  );
}

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 desk:contents">
      <dt className="w-16 shrink-0 text-ink-2">{term}</dt>
      <dd className="min-w-0 flex-1">{children}</dd>
    </div>
  );
}
