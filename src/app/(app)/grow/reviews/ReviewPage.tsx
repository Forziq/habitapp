import { Orbit, Quote } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/Button";
import { CountUp } from "@/components/CountUp";
import { Card } from "@/components/Card";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { monthName } from "@/lib/dates";
import { reviewHref } from "@/lib/reviews";
import { wrappedHref } from "@/lib/wrapped";
import type { HabitsPart, MonthReview, SavedReview, Viewed, WeekReview } from "@/server/services/reviews";
import { MakeLesson } from "../../brain/NoteSheet";
import { RecordLinks } from "../../brain/RecordLinks";
import { PatternRows } from "./charts";
import { weekName } from "./names";
import { changeInWords, monthSections, weekSections, type ReviewSection } from "./sections";

/** A week on one page. */
export function WeekPage({ review }: { review: Viewed<WeekReview> }) {
  const { from, to, today, habits, saved, tasks } = review;
  return (
    <ReviewLayout
      title={weekName(from, to, today)}
      goHref={`${reviewHref("week", from)}/go`}
      saved={saved}
      hero={habits?.percent != null ? { figure: `${habits.percent}%`, words: "of your habits kept", change: changeInWords(habits.change, "the week before") } : { figure: String(tasks.done), words: tasks.done === 1 ? "task done" : "tasks done" }}
      sections={weekSections(review)}
      habits={habits}
    />
  );
}

/** A month on one page. */
export function MonthPage({ review }: { review: Viewed<MonthReview> }) {
  const { month, today, habits, saved, highlights, patterns } = review;
  const sections = monthSections(review);
  return (
    <ReviewLayout
      wrappedHref={wrappedHref(month)}
      title={monthName(month, today)}
      goHref={`${reviewHref("month", month)}/go`}
      saved={saved}
      hero={habits?.percent != null ? { figure: `${habits.percent}%`, words: "of your habits kept", change: changeInWords(habits.change, "the month before") } : { figure: String(highlights.tasksDone), words: highlights.tasksDone === 1 ? "task done" : "tasks done" }}
      sections={patterns.length > 0 ? [...sections, { name: "Patterns", finding: "", body: <PatternRows patterns={patterns} />, bare: true }] : sections}
      habits={habits}
    />
  );
}

/** The one big figure with the habits under it, then a panel for each other part, in two columns on desktop. */
function ReviewLayout({ title, wrappedHref, goHref, saved, hero, sections, habits }: {
  title: string;
  /** The month again, in a few cards. */
  wrappedHref?: string;
  goHref: string;
  saved: SavedReview | null;
  hero: { figure: string; words: string; change?: string };
  sections: ReviewSection[];
  habits: HabitsPart | null;
}) {
  const own = habits && sections.find((section) => section.name === "Habits");
  const others = sections.filter((section) => section !== own);
  const left = others.filter((_, index) => index % 2 === 0);
  const right = others.filter((_, index) => index % 2 === 1);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={title} back={{ href: "/grow/reviews", label: "Reviews" }} />
      {saved?.change && (
        <div>
          <p className="on-field flex items-start gap-2.5 text-title">
            <Quote aria-hidden strokeWidth={1.8} className="mt-1 size-5 shrink-0 text-ink-2" />
            <span className="min-w-0 wrap-anywhere"><span className="sr-only">One thing to change: </span>{saved.change}</span>
          </p>
          <MakeLesson words={saved.change} source={{ type: "review", id: saved.id }} className="ml-4" />
        </div>
      )}
      <Card as="section" hero aria-label="Habits" className="flex flex-col gap-6 p-5 desk:grid desk:grid-cols-2 desk:items-start desk:gap-10 desk:p-8">
        <div className="flex flex-col gap-5">
          <div>
            <p className="figure-xl tracking-[-0.03em]"><CountUp text={hero.figure} /></p>
            <p className="mt-1 text-sm text-ink-2">{hero.words}{hero.change && `, ${hero.change.charAt(0).toLowerCase()}${hero.change.slice(1)}`}</p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Button href={goHref} variant={saved ? "quiet" : "primary"}>{saved ? "Go through it again" : "Go through it"}</Button>
            {wrappedHref && <Button href={wrappedHref} variant="quiet"><Orbit aria-hidden strokeWidth={1.8} className="size-4.5" />Wrapped</Button>}
          </div>
          {own?.chart}
        </div>
        {own?.body}
      </Card>
      {/* On the phone they follow each other; on desktop each column keeps its own heights. */}
      <div className="flex flex-col gap-6 desk:hidden">{others.map((section) => <Panel key={section.name} section={section} />)}</div>
      <div className="grid grid-cols-2 items-start gap-6 max-desk:hidden">
        {[left, right].map((column, index) => <div key={index} className="flex min-w-0 flex-col gap-6">{column.map((section) => <Panel key={section.name} section={section} />)}</div>)}
      </div>
      {saved && <div className="desk:max-w-xl"><RecordLinks type="review" id={saved.id} /></div>}
    </div>
  );
}

function Panel({ section: { name, finding, note, body, bare } }: { section: ReviewSection }) {
  const words: ReactNode = finding && (
    <div>
      <p className={bare ? "text-sm text-ink-2" : "text-title text-balance"}>{finding}</p>
      {note && <p className="mt-0.5 text-sm text-ink-2">{note}</p>}
    </div>
  );
  return (
    <Section label={name}>
      {bare ? <>{words}{body}</> : <Card className="flex flex-col gap-5 p-5 desk:p-6">{words}{body}</Card>}
    </Section>
  );
}
