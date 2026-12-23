"use client";

import { ArrowUp } from "lucide-react";
import { useState, useTransition } from "react";
import { buttonClass } from "@/components/Button";
import { Card } from "@/components/Card";
import { Field } from "@/components/Field";
import { Section } from "@/components/Section";
import { useToast } from "@/components/Toast";
import { instantParts, shortDate } from "@/lib/dates";
import type { ActionResult } from "@/server/actions/result";
import type { Comment } from "@/server/services/trading-shared";

/** Egor's comments on a trade or plan, and a field for the next one. fromPlan: on a trade's page, one written on its plan. */
export function CommentsCard({ comments, onAdd }: { comments: (Comment & { fromPlan?: boolean })[]; onAdd: (body: string) => Promise<ActionResult> }) {
  const toast = useToast();
  const [body, setBody] = useState("");
  const [pending, start] = useTransition();

  function add(event: React.FormEvent) {
    event.preventDefault();
    if (pending || !body.trim()) return;
    start(async () => {
      const result = await onAdd(body);
      if (!result.ok) return void toast(result.error, { tone: "error" });
      setBody("");
    });
  }

  return (
    <Section label="Comments">
      <Card className="flex flex-col gap-4 p-5">
        {comments.map((comment) => {
          const { date, time } = instantParts(comment.createdAt);
          return (
            <div key={comment.id}>
              <p className="whitespace-pre-line wrap-anywhere">{comment.body}</p>
              <p className="text-small mt-0.5 text-ink-2">{shortDate(date)}, <span className="mono text-xs">{time}</span>{comment.fromPlan && " · Plan"}</p>
            </div>
          );
        })}
        <form onSubmit={add} className="flex items-end gap-2">
          <Field as="textarea" id="new-comment" label="Add a comment" rows={1} maxLength={4000} placeholder="Add a comment…" value={body} onChange={(e) => setBody(e.target.value)} className="flex-1 [&_label]:sr-only [&_textarea]:field-sizing-content" />
          <button type="submit" aria-label="Save comment" disabled={pending || !body.trim()} className={`${buttonClass("quiet")} size-12 px-0!`}>
            <ArrowUp aria-hidden strokeWidth={2} className="size-5" />
          </button>
        </form>
      </Card>
    </Section>
  );
}
