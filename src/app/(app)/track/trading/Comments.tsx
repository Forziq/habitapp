"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/Button";
import { Card, SectionLabel } from "@/components/Card";
import { Field } from "@/components/Field";
import { useToast } from "@/components/Toast";
import { instantParts, shortDate } from "@/lib/dates";
import type { ActionResult } from "@/server/actions/result";
import type { Comment } from "@/server/services/trading-shared";

/** Egor's comments on a trade or plan, and a field for the next one. */
export function CommentsCard({ comments, onAdd }: { comments: Comment[]; onAdd: (body: string) => Promise<ActionResult> }) {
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
    <section aria-label="Comments" className="space-y-1.5">
      <SectionLabel>Comments</SectionLabel>
      <Card className="space-y-3 p-4">
        {comments.map((comment) => (
          <div key={comment.id}>
            <p className="whitespace-pre-line break-words">{comment.body}</p>
            <p className="text-small text-ink-2">{shortDate(instantParts(comment.createdAt).date)} {instantParts(comment.createdAt).time}</p>
          </div>
        ))}
        <form onSubmit={add} className="space-y-3">
          <Field as="textarea" id="new-comment" label="Add a comment" rows={3} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} />
          <Button type="submit" variant="quiet" disabled={pending || !body.trim()}>Save comment</Button>
        </form>
      </Card>
    </section>
  );
}
