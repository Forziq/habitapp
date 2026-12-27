"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Card } from "@/components/Card";
import { Field } from "@/components/Field";
import { Steps, type Step } from "@/components/Steps";
import { useToast } from "@/components/Toast";
import { monthName } from "@/lib/dates";
import { addMonths } from "@/lib/money";
import { CHANGE_MAX, reviewHref } from "@/lib/reviews";
import { saveReview } from "@/server/actions/reviews";
import type { MonthReview, Viewed, WeekReview } from "@/server/services/reviews";
import { PartName, PatternRows } from "./charts";
import { weekName } from "./names";
import { PlanWeek, planName, type Placed } from "./PlanWeek";
import { monthSections, weekSections, type ReviewSection } from "./sections";

const toStep = ({ name, finding, note, chart, body, bare }: ReviewSection): Step => ({ name, title: finding, subtitle: note, body: bare ? body : <Card className="p-5 desk:max-w-160 desk:p-7">{chart ? <div className="flex flex-col gap-5">{chart}{body}</div> : body}</Card> });

/** The week, one part at a time, and then a day for what has none. */
export function WeekSteps({ review }: { review: Viewed<WeekReview> }) {
  const { from, to, today, next } = review;
  const [placed, setPlaced] = useState<Placed>({});
  const waiting = next.toPlace.length;
  const chosen = Object.entries(placed).flatMap(([id, date]) => (date === "leave" ? [] : [{ id: Number(id), date }]));
  const steps = weekSections(review).map(toStep);
  if (next.open) {
    steps.push({
      name: planName(next, today),
      title: waiting === 0 ? "Everything has a day" : `${waiting} ${waiting === 1 ? "task has" : "tasks have"} no day yet`,
      subtitle: waiting === 0 ? "Nothing to place" : chosen.length > 0 ? `${chosen.length} placed` : "Pick a day, or leave it",
      body: <PlanWeek next={next} today={today} placed={placed} onPlace={setPlaced} />,
    });
  }
  return <Review name={weekName(from, to, today)} href={reviewHref("week", from)} steps={steps} save={() => saveReview({ week: from, tasks: next.open ? chosen : undefined })} />;
}

/** The month, one part at a time, and then one thing to change. */
export function MonthSteps({ review }: { review: Viewed<MonthReview> }) {
  const { month, today, aim, patterns, saved } = review;
  const [change, setChange] = useState(saved?.change ?? "");
  const nextMonth = monthName(addMonths(month, 1), today);
  const steps: Step[] = [
    ...monthSections(review).map(toStep),
    {
      name: "Next month",
      title: "One thing to change",
      subtitle: `Shown in Grow all through ${nextMonth}`,
      body: (
        <div className="flex flex-col gap-5 desk:max-w-160">
          <Card className="flex flex-col gap-3 p-5 desk:p-7">
            <Field as="textarea" id="review-change" label={`In ${nextMonth}`} rows={2} maxLength={CHANGE_MAX} placeholder="One line is enough" value={change} onChange={(event) => setChange(event.target.value)} />
            {aim && <p className="text-small text-ink-2 wrap-anywhere">For {monthName(month, today)} it was “{aim}”</p>}
          </Card>
          {patterns.length > 0 && <div className="flex flex-col gap-2"><PartName>What kept happening</PartName><PatternRows patterns={patterns} /></div>}
        </div>
      ),
    },
  ];
  return <Review name={monthName(month, today)} href={reviewHref("month", month)} steps={steps} save={() => saveReview({ month, change })} />;
}

function Review({ name, href, steps, save }: { name: string; href: string; steps: Step[]; save: () => ReturnType<typeof saveReview> }) {
  const router = useRouter();
  const toast = useToast();
  return (
    <Steps
      label={name}
      closeHref="/grow/reviews"
      steps={steps}
      finish="Finish"
      save={(step) => (step === steps.length - 1 ? save() : null)}
      onFinished={() => {
        toast("Review saved");
        router.push(href);
      }}
    />
  );
}
