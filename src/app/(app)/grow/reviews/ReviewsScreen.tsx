"use client";

import { CalendarCheck } from "lucide-react";
import { useState } from "react";
import { Bars } from "@/components/Bars";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { dayMonth, longDate, monthName } from "@/lib/dates";
import { addDays, weekdayIndex } from "@/lib/day";
import { quarterName, reviewHref } from "@/lib/reviews";
import type { getReviewsView } from "@/server/queries";
import type { QuarterRow as QuarterDone } from "@/server/services/quarter-reviews";
import type { ReviewRow } from "@/server/services/reviews";
import { reviewName, weekName } from "./names";
import { QuarterWaiting } from "./QuarterWaiting";

const SHOWN = 12;
const WEEKS_DRAWN = 8;

type Props = Awaited<ReturnType<typeof getReviewsView>>;

/** The review that's waiting, then every one that was done. */
export function ReviewsScreen({ today, due, reviewDay, reviews, quarters }: Props) {
  const [all, setAll] = useState(false);
  const { week, month, quarter } = due;
  const waiting = [
    !week.saved && { key: "week", kind: "Week", name: weekName(week.from, week.to, today), href: `${reviewHref("week", week.from)}/go` },
    !month.saved && { key: "month", kind: "Month", name: monthName(month.month, today), href: `${reviewHref("month", month.month)}/go` },
  ].filter((one) => !!one);
  const [first, second] = waiting;
  const nextDay = addDays(today, (reviewDay - weekdayIndex(today) + 7) % 7 || 7);
  // By the time they look back on, the latest first.
  const done = [...reviews, ...quarters].sort((a, b) => b.to.localeCompare(a.to));
  const weeks = reviews.filter((one) => one.kind === "week" && one.percent !== null).slice(0, WEEKS_DRAWN).reverse();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Reviews" back={{ href: "/grow", label: "Grow" }} backOnPhoneOnly />
      <div className="flex flex-col gap-6 desk:grid desk:grid-cols-2 desk:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          {!first && quarter && <QuarterWaiting waiting={quarter} hero />}
          {(first || !quarter) && <Card as="section" hero aria-label="Next review" className="flex flex-col gap-5 p-5 desk:p-8">
            {first ? (
              <>
                <div>
                  <h2 className="eyebrow">{first.kind} to review</h2>
                  <p className="text-display mt-1">{first.name}</p>
                </div>
                <Button href={first.href} className="desk:self-start">Start</Button>
              </>
            ) : (
              <div>
                <h2 className="eyebrow">Next review</h2>
                <p className="text-display mt-1">{longDate(nextDay)}</p>
                <p className="mt-1 text-sm text-ink-2">The last ones are done</p>
              </div>
            )}
          </Card>}
          {first && quarter && <QuarterWaiting waiting={quarter} />}
          {second && (
            <ListGroup label="Also waiting">
              <ListRow tall href={second.href} title={second.name} subtitle={`${second.kind} to review`} />
            </ListGroup>
          )}
          {weeks.length > 1 && (
            <Section label="Habits kept, week by week">
              <Card className="p-5 desk:p-6">
                <Bars
                  height={110}
                  most={100}
                  label={`Habits kept each week: ${weeks.map((one) => `from ${dayMonth(one.from)} ${one.percent}%`).join(", ")}`}
                  bars={weeks.map((one) => ({ key: one.period, value: one.percent!, figure: `${one.percent}%`, labelled: true, tick: `${Number(one.from.slice(8))}/${Number(one.from.slice(5, 7))}`, title: `${reviewName(one, today)}: ${one.percent}%` }))}
                />
              </Card>
            </Section>
          )}
        </div>
        <Section label="Done">
          {done.length === 0 ? (
            <Card className="flex items-center gap-3 p-5 text-sm text-ink-2"><CalendarCheck aria-hidden strokeWidth={1.8} className="size-5 shrink-0" />Reviews you finish stay here</Card>
          ) : (
            <>
              <ListGroup label="Done">{(all ? done : done.slice(0, SHOWN)).map((review) => review.kind === "quarter" ? <QuarterRow key={`quarter ${review.period}`} review={review} /> : <DoneRow key={`${review.kind} ${review.period}`} review={review} today={today} />)}</ListGroup>
              {!all && done.length > SHOWN && <Button variant="ghost" size="small" onClick={() => setAll(true)} className="self-start">Show all <span className="mono">{done.length}</span></Button>}
            </>
          )}
        </Section>
      </div>
    </div>
  );
}

function QuarterRow({ review: { period, answers } }: { review: QuarterDone }) {
  return <ListRow tall href={reviewHref("quarter", period)} title={quarterName(period)} subtitle={`Quarter · ${answers} ${answers === 1 ? "answer" : "answers"}`} />;
}

function DoneRow({ review, today }: { review: ReviewRow; today: string }) {
  const { kind, period, plan, change, percent } = review;
  const more = kind === "month" ? change && `“${change}”` : plan.length > 0 && `${plan.length} ${plan.length === 1 ? "task" : "tasks"} planned`;
  return (
    <ListRow
      tall
      href={reviewHref(kind, period)}
      title={reviewName(review, today)}
      subtitle={<span className="line-clamp-2 wrap-anywhere">{[kind === "month" ? "Month" : "Week", more].filter(Boolean).join(" · ")}</span>}
      after={percent !== null && <span className="mono shrink-0 text-lg font-medium">{percent}%<span className="sr-only"> of habits kept</span></span>}
    />
  );
}
