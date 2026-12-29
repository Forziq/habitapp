"use client";

import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/Button";
import { Chip } from "@/components/Chip";
import { fieldClass, FieldError } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { QUESTION_MAX, QUESTIONS_MAX } from "@/lib/reviews";
import { saveQuestions } from "@/server/actions/reviews";
import type { QuestionItem } from "@/server/services/quarter-reviews";

const FORM_ID = "questions-form";

/** A new one has no id yet. */
type Draft = { key: number; id?: number; text: string; perGoal: boolean };

/** What Claude asks each quarter: change, move, add or leave out. Reviews that are done keep their own questions. */
export function QuestionsSheet({ open, questions, onClose }: { open: boolean; questions: QuestionItem[]; onClose: () => void }) {
  const toast = useToast();
  const [drafts, setDrafts] = useState<Draft[]>(questions.map((one) => ({ key: one.id, ...one })));
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const change = (key: number, patch: Partial<Draft>) => setDrafts(drafts.map((one) => (one.key === key ? { ...one, ...patch } : one)));

  function move(index: number, by: 1 | -1) {
    const after = [...drafts];
    [after[index], after[index + by]] = [after[index + by], after[index]];
    setDrafts(after);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const result = await saveQuestions({ questions: drafts.map(({ id, text, perGoal }) => ({ id, text, perGoal })) }).catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Try again." }));
    setSaving(false);
    if (!result.ok) return setError(result.error);
    onClose();
    toast("Questions saved");
  }

  return (
    <Sheet open={open} onClose={onClose} detent="large" title="Questions" intro="Claude asks these every quarter" primaryAction={{ label: saving ? "Saving…" : "Save", form: FORM_ID, working: saving }}>
      <form id={FORM_ID} onSubmit={save} noValidate className="flex flex-col gap-5">
        <ol className="flex flex-col gap-5">
          {drafts.map((draft, index) => (
            <li key={draft.key} className="flex flex-col gap-2">
              <textarea aria-label={`Question ${index + 1}`} rows={2} maxLength={QUESTION_MAX} value={draft.text} onChange={(event) => change(draft.key, { text: event.target.value })} className={`${fieldClass} h-auto resize-none py-3`} />
              <div className="flex items-center gap-1">
                <Chip selected={draft.perGoal} onClick={() => change(draft.key, { perGoal: !draft.perGoal })} className="mr-auto">For each goal</Chip>
                <IconButton label={`Move question ${index + 1} up`} variant="plain" disabled={index === 0} onClick={() => move(index, -1)} icon={<ArrowUp aria-hidden strokeWidth={1.8} className="size-5" />} />
                <IconButton label={`Move question ${index + 1} down`} variant="plain" disabled={index === drafts.length - 1} onClick={() => move(index, 1)} icon={<ArrowDown aria-hidden strokeWidth={1.8} className="size-5" />} />
                <IconButton label={`Remove question ${index + 1}`} variant="plain" disabled={drafts.length === 1} onClick={() => setDrafts(drafts.filter((one) => one !== draft))} icon={<X aria-hidden strokeWidth={1.8} className="size-5" />} />
              </div>
            </li>
          ))}
        </ol>
        {drafts.length < QUESTIONS_MAX && (
          <Button variant="quiet" onClick={() => setDrafts([...drafts, { key: Math.min(0, ...drafts.map((one) => one.key)) - 1, text: "", perGoal: false }])} className="self-start">
            <Plus aria-hidden strokeWidth={2} className="size-4.5" />Add a question
          </Button>
        )}
        {error && <FieldError>{error}</FieldError>}
      </form>
    </Sheet>
  );
}
