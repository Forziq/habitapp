import Link from "next/link";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Section } from "@/components/Section";
import { dayMonthLong, weekdayName } from "@/lib/dates";
import { inDays, initials, personHref } from "@/lib/people";
import type { ComingBirthday } from "@/server/services/people";

/** Someone's initials. Their name is always beside it, so it says nothing itself. */
export function PersonTile({ name, large }: { name: string; large?: boolean }) {
  return (
    <span aria-hidden className={`mono grid shrink-0 place-items-center bg-track font-medium ${large ? "size-16 rounded-row text-xl" : "size-10 rounded-field text-[0.8125rem]"}`}>
      {initials(name)}
    </span>
  );
}

const turning = (turns: number | null) => (turns === null || turns <= 0 ? null : `turns ${turns}`);

/** Birthdays in the next month. hero: the nearest one big, for the empty side of the desktop's split view. */
export function ComingUp({ coming, hero, className }: { coming: ComingBirthday[]; hero?: boolean; className?: string }) {
  const [first, ...later] = coming;
  const rows = hero ? later : coming;
  return (
    <div className={`flex flex-col gap-6 ${className ?? ""}`}>
      {hero && (
        <section aria-label="Next birthday">
          <Link href={personHref(first.id)} className="glass glass-strong pressable flex flex-col gap-6 rounded-hero p-8">
            <span className="eyebrow">Next birthday</span>
            <span className="flex items-center gap-5">
              <PersonTile name={first.name} large />
              <span className="min-w-0">
                <span className="text-title block wrap-anywhere">{first.name}</span>
                <span className="block text-sm text-ink-2">{[`${weekdayName(first.date)} ${dayMonthLong(first.date)}`, turning(first.turns)].filter(Boolean).join(" · ")}</span>
              </span>
            </span>
            <DaysLeft days={first.daysLeft} />
          </Link>
        </section>
      )}
      {rows.length > 0 && (
        <Section label="Coming up">
          <ListGroup label="Coming up">
            {rows.map(({ id, name, date, daysLeft, turns }) => (
              <ListRow
                key={id}
                href={personHref(id)}
                chevron={false}
                leading={<PersonTile name={name} />}
                title={name}
                subtitle={[dayMonthLong(date), turning(turns)].filter(Boolean).join(" · ")}
                after={<span className="shrink-0 text-sm text-ink-2">{inDays(daysLeft)}</span>}
              />
            ))}
          </ListGroup>
        </Section>
      )}
    </div>
  );
}

/** The figure of a birthday: how many days it is away. */
export function DaysLeft({ days }: { days: number }) {
  if (days === 0) return <span className="text-title block">Today</span>;
  return (
    <span className="block whitespace-nowrap">
      <span className="figure-xl tracking-[-0.03em]">{days}</span> <span className="text-sm text-ink-2">{days === 1 ? "day" : "days"} to go</span>
    </span>
  );
}
