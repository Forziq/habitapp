"use client";

import { ChevronDown, ListChecks, Pencil } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Card } from "@/components/Card";
import { Field, FieldError } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { Menu } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { Sheet } from "@/components/Sheet";
import { useOpenKey } from "@/components/useSheetDialog";
import { goalHref, periodKind, periodName } from "@/lib/goals";
import { ANSWER_MAX, lookBackWords, quarterName } from "@/lib/reviews";
import { correctAnswer } from "@/server/actions/reviews";
import type { AnswerItem, QuarterReview } from "@/server/services/quarter-reviews";
import { QuarterWaiting } from "./QuarterWaiting";
import { QuestionsSheet } from "./QuestionsSheet";

const FORM_ID = "answer-form";

/** One answer, or the place for it, with what he said the time before. */
type Line = { key: string; goal: { id: number; name: string; period: string } | null; now: AnswerItem | null; before: AnswerItem | null };
type Block = { questionId: number; question: string; perGoal: boolean; lines: Line[] };

/** The questions with their answers; those still to come too while the review is under way. */
function blocksOf({ answers, open, last }: QuarterReview): Block[] {
  const blocks = new Map<number, Block>();
  // A month's goal has a new id every month, but the same name.
  const before = (questionId: number, goal: Line["goal"]) =>
    last?.answers.find((one) => one.questionId === questionId && (goal ? one.goalId === goal.id : one.goalId === null)) ??
    last?.answers.find((one) => one.questionId === questionId && goal !== null && one.goalName === goal.name && periodKind(one.goalPeriod ?? "") === periodKind(goal.period)) ??
    null;
  const add = (questionId: number, question: string, goal: Line["goal"], now: AnswerItem | null) => {
    const block = blocks.get(questionId) ?? { questionId, question, perGoal: goal !== null, lines: [] };
    block.lines.push({ key: `${questionId} ${goal?.id}`, goal, now, before: before(questionId, goal) });
    blocks.set(questionId, block);
  };
  const goalOf = ({ goalId, goalName, goalPeriod }: Pick<AnswerItem, "goalId" | "goalName" | "goalPeriod">) => (goalId === null ? null : { id: goalId, name: goalName ?? "", period: goalPeriod ?? "" });
  for (const one of answers) add(one.questionId, one.question, goalOf(one), one);
  for (const one of open) add(one.questionId, one.question, goalOf(one), null);
  return [...blocks.values()];
}

/** A quarter's review: the plan for each goal big, then what he said about the quarter before, beside his last answers. */
export function QuarterPage({ review }: { review: QuarterReview }) {
  const { quarter, finishedAt, answers, open, questions, last } = review;
  const [editing, setEditing] = useState(false);
  const [correcting, setCorrecting] = useState<AnswerItem | null>(null);
  const questionsKey = useOpenKey(editing);
  const done = finishedAt !== null;
  const blocks = blocksOf(done ? { ...review, open: [] } : review);
  const order = (block: Block) => questions.findIndex((one) => one.id === block.questionId);
  if (!done) blocks.sort((a, b) => order(a) - order(b));
  const plan = blocks.filter((block) => block.perGoal);
  const others = blocks.filter((block) => !block.perGoal);
  const lastName = last && quarterName(last.quarter);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={quarterName(quarter)}
        subtitle={`Looks back on ${lookBackWords(quarter)}`}
        back={{ href: "/grow/reviews", label: "Reviews" }}
        actions={<Menu label="More" items={[{ label: "Edit questions", icon: ListChecks, onSelect: () => setEditing(true) }]} />}
      />
      {!done && <QuarterWaiting waiting={{ quarter, answered: answers.length, open: open.length }} onItsPage />}
      {plan.map((block) => <Answers key={block.questionId} block={block} hero today={review.today} lastName={lastName} onCorrect={setCorrecting} />)}
      {others.map((block) => <Answers key={block.questionId} block={block} today={review.today} lastName={lastName} onCorrect={setCorrecting} />)}
      <QuestionsSheet key={questionsKey} open={editing} questions={questions} onClose={() => setEditing(false)} />
      <CorrectSheet key={correcting?.id ?? "none"} answer={correcting} onClose={() => setCorrecting(null)} />
    </div>
  );
}

type AnswersProps = { block: Block; hero?: boolean; today: string; lastName: string | null; onCorrect: (answer: AnswerItem) => void };

function Answers({ block: { question, lines, perGoal }, hero, today, lastName, onCorrect }: AnswersProps) {
  // Goals he hasn't come to yet are only counted.
  const shown = perGoal ? lines.filter((line) => line.now) : lines;
  const toCome = lines.length - shown.length;
  return (
    <Card as="section" hero={hero} aria-label={question} className="flex flex-col gap-2 p-5 desk:p-7">
      <h2 className={hero ? "text-field-label" : "text-title text-balance wrap-anywhere"}>{question}</h2>
      <ul className="divide-y divide-line">
        {shown.map((line) => <AnswerLine key={line.key} line={line} asked={question} today={today} lastName={lastName} onCorrect={onCorrect} />)}
      </ul>
      {toCome > 0 && <p className="text-sm text-ink-2"><span className="mono">{toCome}</span> {toCome === 1 ? "goal" : "goals"} to go</p>}
    </Card>
  );
}

function AnswerLine({ line: { goal, now, before }, asked, today, lastName, onCorrect }: { line: Line; asked: string; today: string; lastName: string | null; onCorrect: (answer: AnswerItem) => void }) {
  const said = before && (
    <>
      {before.question !== asked && <p className="text-small mb-1 wrap-anywhere">{before.question}</p>}
      {before.goalFigure && <p className="mono text-sm">{before.goalFigure}</p>}
      <p className="whitespace-pre-line wrap-anywhere">{before.answer}</p>
    </>
  );
  return (
    <li className="py-4 first:pt-1 last:pb-0 desk:grid desk:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] desk:gap-10">
      <div className="flex min-w-0 items-start gap-2">
        <div className="min-w-0 flex-1">
          {goal && (
            <div className="mb-2">
              <Link href={goalHref(goal.id)} className="inline-flex min-h-11 items-center font-medium underline-offset-4 wrap-anywhere hover:underline">{goal.name}</Link>
              <p className="text-small -mt-1.5 mb-1 text-ink-2">{periodName(goal.period, today)}</p>
              {now?.goalFigure && <p className="figure-md">{now.goalFigure}</p>}
            </div>
          )}
          {now ? <p className="text-body whitespace-pre-line wrap-anywhere">{now.answer}</p> : <p className="text-sm text-ink-2">Not answered yet</p>}
        </div>
        {now && <span className="-my-2.5"><IconButton label={goal ? `Correct the answer for ${goal.name}` : "Correct this answer"} variant="plain" onClick={() => onCorrect(now)} icon={<Pencil aria-hidden strokeWidth={1.8} className="size-4.5" />} /></span>}
      </div>
      {said && (
        <>
          <details className="group mt-1 text-ink-2 desk:hidden">
            <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 text-sm font-medium [&::-webkit-details-marker]:hidden">
              In {lastName}
              <ChevronDown aria-hidden strokeWidth={1.8} className="size-4 transition-transform duration-fast group-open:rotate-180" />
            </summary>
            <div className="pb-1">{said}</div>
          </details>
          <div className="min-w-0 border-l border-line pl-6 text-ink-2 max-desk:hidden">
            <p className="eyebrow mb-2">In {lastName}</p>
            {said}
          </div>
        </>
      )}
    </li>
  );
}

function CorrectSheet({ answer, onClose }: { answer: AnswerItem | null; onClose: () => void }) {
  const [words, setWords] = useState(answer?.answer ?? "");
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!answer || saving) return;
    setSaving(true);
    const result = await correctAnswer(answer.id, words).catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Try again." }));
    setSaving(false);
    if (!result.ok) return setError(result.error);
    onClose();
  }

  return (
    <Sheet open={answer !== null} onClose={onClose} title="Correct your answer" intro={answer?.goalName ?? undefined} primaryAction={{ label: saving ? "Saving…" : "Save", form: FORM_ID, working: saving }}>
      {answer && (
        <form id={FORM_ID} onSubmit={save} noValidate className="flex flex-col gap-3">
          <Field id="answer-words" as="textarea" rows={7} label={answer.question} maxLength={ANSWER_MAX} value={words} onChange={(event) => setWords(event.target.value)} />
          {error && <FieldError>{error}</FieldError>}
        </form>
      )}
    </Sheet>
  );
}
