"use client";

import { Sparkles, SwatchBook } from "lucide-react";
import { startTransition, useState, type FormEvent } from "react";
import { Button } from "@/components/Button";
import { Field, FieldError } from "@/components/Field";
import type { MenuItem } from "@/components/Menu";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { useOpenKey } from "@/components/useSheetDialog";
import { SCENE_NOTE_MAX, type Background } from "@/lib/media";
import { answerBackground, askForBackground, bringBackground } from "@/server/actions/media";

const AGAIN_FORM = "background-again";

/** His answers to what Claude drew round a poster. The same on New backgrounds and on the title's own page. */
export function useAnswer(mediaId: number, state: "drawn" | "kept") {
  const toast = useToast();
  const [working, setWorking] = useState(false);

  function answer(what: "keep" | "none") {
    setWorking(true);
    if (what === "keep") pressField();
    startTransition(async () => {
      const result = await answerBackground(mediaId, { answer: what });
      setWorking(false);
      if (!result.ok) return toast(result.error, { tone: "error" });
      if (what === "keep") return toast("Kept");
      toast("Only its colours now", { action: { label: "Undo", onClick: () => void bringBackground(mediaId, state).then((undone) => !undone.ok && toast(undone.error, { tone: "error" })) } });
    });
  }

  return { working, answer };
}

type SheetProps = { open: boolean; mediaId: number; title: string; onClose: () => void };

/** One field: what should be different. With `state` it also has the other two answers. */
export function AgainSheet({ open, mediaId, title, state, onClose }: SheetProps & { state?: "drawn" | "kept" }) {
  const toast = useToast();
  const { answer } = useAnswer(mediaId, state ?? "drawn");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>();

  async function submit(event: FormEvent) {
    event.preventDefault();
    const result = await answerBackground(mediaId, { answer: "again", note });
    if (!result.ok) return setError(result.error);
    onClose();
    toast("Queued for Claude");
  }
  const choose = (what: "keep" | "none") => {
    onClose();
    answer(what);
  };

  return (
    <Sheet open={open} onClose={onClose} title={state ? "Its background" : "Try again"} intro={title} primaryAction={{ label: "Try again", form: AGAIN_FORM }}>
      <form id={AGAIN_FORM} onSubmit={submit} className="flex flex-col gap-4">
        {state && (
          <div className="flex gap-2.5">
            {state === "drawn" && <Button variant="quiet" onClick={() => choose("keep")} className="flex-1">Keep</Button>}
            <Button variant="quiet" onClick={() => choose("none")} className="flex-1">Just the gradient</Button>
          </div>
        )}
        <Field id="background-note" as="textarea" rows={3} label="What should change?" maxLength={SCENE_NOTE_MAX} placeholder="Optional" value={note} onChange={(event) => setNote(event.target.value)} />
        {error && <FieldError>{error}</FieldError>}
      </form>
    </Sheet>
  );
}

/** What a title's … menu offers: its background, or to have one drawn. Nothing without a poster, or while it's queued. */
export function useBackground({ id, title }: { id: number; title: string }, background: Background | null) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const key = useOpenKey(open);

  function ask() {
    startTransition(async () => {
      const result = await askForBackground(id);
      if (!result.ok) return toast(result.error, { tone: "error" });
      toast("Queued for Claude");
    });
  }

  const has = background === "drawn" || background === "kept" ? background : undefined;
  const items: MenuItem[] = has ? [{ label: "Its background", icon: SwatchBook, onSelect: () => setOpen(true) }] : background === "none" ? [{ label: "Draw its background", icon: Sparkles, onSelect: ask }] : [];
  return { items, sheet: <AgainSheet key={`background-${key}`} open={open} mediaId={id} title={title} state={has} onClose={() => setOpen(false)} /> };
}
