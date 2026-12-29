"use client";

import { Plus, Target } from "lucide-react";
import { startTransition, useState } from "react";
import { CountUp } from "@/components/CountUp";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Chip } from "@/components/Chip";
import { EmptyState } from "@/components/EmptyState";
import { Field, FieldError } from "@/components/Field";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { Sheet } from "@/components/Sheet";
import { StatTile } from "@/components/StatTile";
import { useToast } from "@/components/Toast";
import { dayMonth } from "@/lib/dates";
import { bandOf, formatPercent, GRADE_BANDS, percentInput, restOf, targetWords, WHOLE } from "@/lib/grades";
import { setGradeTarget } from "@/server/actions/grades";
import type { AssessmentItem, GradeModule } from "@/server/services/grades";
import { AssessmentSheet } from "../AssessmentSheet";

const TARGET_FORM = "grade-target-form";

/** The page's one figure, by where the module stands. */
function headline({ state, needed, average, earned, best, left, target, assessments }: GradeModule): { label: string; figure: string; words: string } {
  const aim = targetWords(target);
  const share = formatPercent(left);
  if (state === "secured") return { label: "Earned already", figure: formatPercent(earned), words: `of the module: enough for ${aim}` };
  if (state === "out_of_reach") return { label: "Best you can still get", figure: formatPercent(best), words: `so ${aim} is out of reach` };
  if (state === "reached") return { label: "Final grade", figure: formatPercent(average!), words: `enough for ${aim}` };
  if (state === "missed") return { label: "Final grade", figure: formatPercent(average!), words: `short of ${aim}` };
  return { label: `Needed in ${restOf(assessments, left)}`, figure: formatPercent(needed!), words: `for ${aim}, with ${share} of the module to come` };
}

/** One module: what the exam needs for the target, and everything that counts. */
export function ModuleScreen({ module: shown }: { module: GradeModule }) {
  const toast = useToast();
  const [sheet, setSheet] = useState<{ assessment?: AssessmentItem } | null>(null);
  const [typing, setTyping] = useState(false);
  const { key, title, code, target, average, marked, earned, best, planned, assessments } = shown;
  const { label, figure, words } = headline(shown);

  function aimFor(value: number) {
    startTransition(async () => {
      const result = await setGradeTarget(key, percentInput(value));
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  // By date, those without one last.
  const toCome = assessments.filter((one) => one.mark === null).sort((a, b) => (a.dueDate ?? "9").localeCompare(b.dueDate ?? "9"));
  const done = assessments.filter((one) => one.mark !== null);
  const notAdded = planned < WHOLE && <><span className="mono">{formatPercent(WHOLE - planned)}</span> not added yet</>;
  const weightOf = (one: AssessmentItem) => <><span className="mono">{formatPercent(one.weight)}</span> of the module</>;

  const width = (value: number) => `${(value / WHOLE) * 100}%`;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={title} back={{ href: "/track/grades", label: "Grades" }} subtitle={code !== "" && <span className="mono">{code}</span>} />
      <div className="flex flex-col gap-6 desk:grid desk:grid-cols-2 desk:items-start">
        <div className="flex min-w-0 flex-col gap-3">
          <Card as="section" hero aria-label={label} className="flex flex-col gap-4 p-5 desk:p-7">
            <h2 className="eyebrow wrap-anywhere">{label}</h2>
            <div>
              <p className="mono text-[3.25rem] font-medium leading-tight tracking-[-0.03em] desk:text-[3.75rem]"><CountUp text={figure} /></p>
              <p className="mt-1 text-sm text-ink-2">{words}</p>
            </div>
            {/* Earned in ink, what can still be earned in a dashed outline, and a mark at the target. */}
            <span role="img" aria-label={`${formatPercent(earned)} earned, ${formatPercent(best)} at most, target ${formatPercent(target)}`} className="relative block h-3 rounded-[4px] bg-track">
              <span className="absolute inset-y-0 left-0 rounded-[4px] border border-dashed border-ink-3" style={{ width: width(best) }} />
              <span className="absolute inset-y-0 left-0 rounded-[4px] bg-ink" style={{ width: width(earned) }} />
              <span className="absolute -inset-y-1.5 w-0.5 -translate-x-1/2 rounded-full bg-ink" style={{ left: width(target) }} />
            </span>
            <div role="group" aria-label="Aim for" className="grid grid-cols-5 gap-1.5">
              {GRADE_BANDS.map((band) => <Chip key={band.label} className="px-1!" selected={band.target === target} onClick={() => aimFor(band.target)}>{band.label}</Chip>)}
              <Chip className="px-1!" selected={bandOf(target) === null} onClick={() => setTyping(true)}>{bandOf(target) === null ? formatPercent(target) : "Other"}</Chip>
            </div>
            <Button onClick={() => setSheet({})}><Plus aria-hidden strokeWidth={2} className="size-4.5" />Add a mark</Button>
          </Card>
          <div className="grid grid-cols-2 gap-3">
            <StatTile label="Average so far">{average === null ? "–" : formatPercent(average)}</StatTile>
            <StatTile label="Marked">{formatPercent(marked)}</StatTile>
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          {assessments.length === 0 && <Section label="What counts"><EmptyState icon={Target} title="Nothing added yet" message="Add the exam too, without a mark." className="py-6" /></Section>}
          {toCome.length > 0 && (
            <Section label="Still to come" aside={notAdded}>
              <ListGroup label="Still to come">
                {toCome.map((one) => (
                  <ListRow
                    key={one.id}
                    title={one.name}
                    subtitle={weightOf(one)}
                    after={one.dueDate !== null && <span className="mono shrink-0 text-sm text-ink-2"><span className="sr-only">On </span>{dayMonth(one.dueDate)}</span>}
                    disclosure
                    onClick={() => setSheet({ assessment: one })}
                  />
                ))}
              </ListGroup>
            </Section>
          )}
          {done.length > 0 && (
            <Section label="Marked" aside={toCome.length === 0 && notAdded}>
              <ListGroup label="Marked">
                {done.map((one) => <ListRow key={one.id} title={one.name} subtitle={weightOf(one)} after={<span className="mono shrink-0 text-lg font-medium">{formatPercent(one.mark!)}</span>} disclosure onClick={() => setSheet({ assessment: one })} />)}
              </ListGroup>
            </Section>
          )}
        </div>
      </div>
      <AssessmentSheet open={sheet !== null} onClose={() => setSheet(null)} modules={[shown]} assessment={sheet?.assessment} />
      <Sheet open={typing} onClose={() => setTyping(false)} title="Aim for" primaryAction={{ label: "Save", form: TARGET_FORM }}>
        {typing && <TargetForm module={key} target={target} onDone={() => setTyping(false)} />}
      </Sheet>
    </div>
  );
}

function TargetForm({ module: key, target, onDone }: { module: string; target: number; onDone: () => void }) {
  const [value, setValue] = useState(percentInput(target));
  const [error, setError] = useState<string>();

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const result = await setGradeTarget(key, value);
    if (!result.ok) return setError(result.error);
    onDone();
  }

  return (
    <form id={TARGET_FORM} onSubmit={save} noValidate>
      {error && <FieldError>{error}</FieldError>}
      <Field id="grade-target" label="Target, %" figure inputMode="decimal" maxLength={8} autoComplete="off" value={value} onChange={(event) => setValue(event.target.value)} />
    </form>
  );
}
