"use client";

import { GraduationCap, Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/Button";
import { CountUp } from "@/components/CountUp";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Meter } from "@/components/Meter";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { ToneSquare } from "@/components/TonePicker";
import { averageOf, formatPercent, restOf, targetWords, WHOLE } from "@/lib/grades";
import type { GradeModule } from "@/server/services/grades";
import { AssessmentSheet } from "./AssessmentSheet";

/** What the module still asks for, in a line. */
function needLine({ state, needed, target, best, left, assessments }: GradeModule) {
  const aim = targetWords(target);
  if (state === "secured") return `Enough for ${aim} already`;
  if (state === "out_of_reach") return <>Out of reach for {aim}, <span className="mono">{formatPercent(best)}</span> at most</>;
  if (state === "reached") return `Finished, enough for ${aim}`;
  if (state === "missed") return `Finished, short of ${aim}`;
  return <>Needs <span className="mono">{formatPercent(needed!)}</span> in {restOf(assessments, left)} for {aim}</>;
}

/** Every module's average and what it still needs. */
export function GradesScreen({ modules }: { modules: GradeModule[] }) {
  const [adding, setAdding] = useState(false);
  const overall = averageOf(modules);
  const started = modules.filter((module) => module.assessments.length > 0);
  const empty = modules.filter((module) => module.assessments.length === 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Grades" back={{ href: "/track", label: "Track" }} />
      {modules.length === 0 ? (
        <EmptyState icon={GraduationCap} title="No modules yet" message="They come from your classes.">
          <Button href="/classes">Go to Classes</Button>
        </EmptyState>
      ) : (
        <div className="flex flex-col gap-6 desk:grid desk:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] desk:items-start">
          <Card as="section" hero aria-label="Average so far" className="flex flex-col gap-4 p-5 desk:p-7">
            <h2 className="eyebrow">Average so far</h2>
            {overall ? (
              <div>
                <p className="mono text-[3.25rem] font-medium leading-tight tracking-[-0.03em] desk:text-[3.75rem]"><CountUp text={formatPercent(overall.average)} /></p>
                <p className="mt-1 text-sm text-ink-2">over <span className="mono">{overall.modules}</span> {overall.modules === 1 ? "module" : "modules"}</p>
              </div>
            ) : (
              <p className="text-title">No marks yet</p>
            )}
            <Button onClick={() => setAdding(true)}><Plus aria-hidden strokeWidth={2} className="size-4.5" />Add a mark</Button>
          </Card>
          <div className="flex min-w-0 flex-col gap-6">
            {started.length > 0 && (
              <Section label="Modules">
                <ListGroup label="Modules">
                  {started.map((module) => (
                    <ListRow
                      key={module.key}
                      tall
                      href={hrefOf(module)}
                      leading={module.colour && <ToneSquare tone={module.colour} className="size-3.5" />}
                      title={module.title}
                      subtitle={
                        <>
                          {needLine(module)}
                          <Meter part={(module.average ?? 0) / WHOLE} mark={module.target / WHOLE} label={`${module.average === null ? "No average yet" : `Average ${formatPercent(module.average)}`}, target ${formatPercent(module.target)}`} className="mt-2.5 mb-1" />
                        </>
                      }
                      after={<span className="mono shrink-0 text-lg font-medium">{module.average === null ? "–" : formatPercent(module.average)}</span>}
                    />
                  ))}
                </ListGroup>
              </Section>
            )}
            {empty.length > 0 && (
              <Section label="Nothing added yet">
                <ListGroup label="Nothing added yet">
                  {empty.map((module) => (
                    <ListRow key={module.key} href={hrefOf(module)} leading={module.colour && <ToneSquare tone={module.colour} className="size-3.5" />} title={module.title} subtitle={module.code || undefined} />
                  ))}
                </ListGroup>
              </Section>
            )}
          </div>
        </div>
      )}
      <AssessmentSheet open={adding} onClose={() => setAdding(false)} modules={modules} />
    </div>
  );
}

const hrefOf = (module: GradeModule) => `/track/grades/module?name=${encodeURIComponent(module.key)}`;
