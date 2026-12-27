"use client";

import { Play } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/Button";
import { Field, FieldError } from "@/components/Field";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { finishVideo, undoFinish } from "@/server/actions/learning";
import type { LearnVideo } from "@/server/services/learning";

export const videoPath = (id: number) => `/track/trading/video/${id}`;

/** YouTube's picture over a drawn one, which stays when there's no connection, with a play mark. */
export function Poster({ video }: { video: LearnVideo }) {
  const [missing, setMissing] = useState(false);
  return (
    <span className="look-dark group relative grid aspect-video place-items-center overflow-hidden rounded-row">
      <svg viewBox="0 0 160 90" aria-hidden className="absolute inset-0 size-full">
        <path d="M0 30H160M0 60H160" strokeWidth={0.5} className="stroke-side" opacity={0.35} />
        <path d="M0 70L30 52L52 60L84 30L104 42L160 12" fill="none" strokeWidth={1.4} className="stroke-side" />
      </svg>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {!missing && <img src={`/api/learning/picture/${video.id}`} alt="" onError={() => setMissing(true)} className="absolute inset-0 size-full object-cover" />}
      <span className="relative grid size-16 place-items-center rounded-full bg-accent text-on-accent transition-[scale] duration-fast group-active:scale-95"><Play aria-hidden strokeWidth={1.8} className="ml-1 size-7 fill-current" /></span>
    </span>
  );
}

/** What he took from the whole video, and that it's watched. */
export function FinishForm({ video, label, quiet, onDone }: { video: LearnVideo; label: string; /** The page has another main button. */ quiet?: boolean; onDone?: () => void }) {
  const toast = useToast();
  const [note, setNote] = useState("");
  const [rule, setRule] = useState("");
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError(undefined);
    setSaving(true);
    const result = await finishVideo({ id: video.id, note: note.trim() || null, rule: rule.trim() || null }).catch(() => ({ ok: false as const, error: "Couldn’t save it. Check your connection." }));
    setSaving(false);
    if (!result.ok) return setError(result.error);
    const { data: added } = result;
    pressField();
    toast(added.note ? (rule.trim() ? "Watched, note and rule saved" : "Watched, note saved to Brain") : "Watched", {
      action: {
        label: "Undo",
        onClick: async () => {
          const undone = await undoFinish(video.id, added);
          if (!undone.ok) toast(undone.error, { tone: "error" });
        },
      },
    });
    onDone?.();
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-3.5">
      {error && <FieldError>{error}</FieldError>}
      <Field as="textarea" id="video-note" label="What did you take from it?" rows={2} maxLength={300} placeholder="One line, saved to Brain" value={note} onChange={(e) => setNote(e.target.value)} />
      <Field id="video-rule" label="A rule to try (optional)" maxLength={60} autoComplete="off" value={rule} onChange={(e) => setRule(e.target.value)} />
      <Button type="submit" variant={quiet ? "quiet" : "primary"} working={saving}>{saving ? "Saving…" : label}</Button>
    </form>
  );
}
