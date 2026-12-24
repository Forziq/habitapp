"use client";

import { Pencil } from "lucide-react";
import { startTransition, useOptimistic, useState, type FormEvent } from "react";
import { Field, FieldError } from "@/components/Field";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { TAKE_MAX } from "@/lib/media";
import { updateMedia } from "@/server/actions/media";
import type { MediaView } from "@/server/services/media-items";
import { RatingField } from "./parts";

const FINISH_FORM = "finish-form";

/** What he made of something that's done: stars that save with one tap, and his line about it. */
export function Verdict({ item, onWrite }: { item: MediaView; onWrite: () => void }) {
  const toast = useToast();
  const [rating, showRating] = useOptimistic(item.rating);

  function rate(next: number | null) {
    pressField();
    startTransition(async () => {
      showRating(next);
      const result = await updateMedia(item.id, { rating: next });
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <RatingField value={rating} onChange={rate} />
      <button type="button" onClick={onWrite} className="row flex min-h-14 items-center gap-3 rounded-row px-4 py-2.5 text-left">
        <span className={`min-w-0 flex-1 wrap-anywhere ${item.take ? "font-medium" : "text-ink-2"}`}>{item.take || "Add a line about it"}</span>
        <Pencil aria-hidden strokeWidth={1.8} className="size-4 shrink-0 text-ink-3" />
      </button>
    </div>
  );
}

/** Opens once something is done. Both are optional. */
export function FinishSheet({ open, item, onClose }: { open: boolean; item: MediaView; onClose: () => void }) {
  const [rating, setRating] = useState(item.rating);
  const [take, setTake] = useState(item.take);
  const [error, setError] = useState<string>();

  async function submit(event: FormEvent) {
    event.preventDefault();
    const result = await updateMedia(item.id, { rating, take });
    if (!result.ok) return setError(result.error);
    pressField();
    onClose();
  }

  return (
    <Sheet open={open} onClose={onClose} title="How was it?" intro={item.title} primaryAction={{ label: "Save", form: FINISH_FORM }} secondaryAction={{ label: "Not now", onClick: onClose }}>
      <form id={FINISH_FORM} onSubmit={submit} className="flex flex-col gap-4">
        <RatingField value={rating} onChange={setRating} />
        <Field id="media-take" label="One line about it" maxLength={TAKE_MAX} autoComplete="off" placeholder="Optional" value={take} onChange={(e) => setTake(e.target.value)} />
        {error && <FieldError>{error}</FieldError>}
      </form>
    </Sheet>
  );
}
