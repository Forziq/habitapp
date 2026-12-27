"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/Button";
import { Field, FieldError } from "@/components/Field";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Sheet } from "@/components/Sheet";
import { TickMark } from "@/components/Tick";
import { useToast } from "@/components/Toast";
import { choosePlaylist, setWatched, startFrom } from "@/server/actions/learning";
import type { ActionResult } from "@/server/actions/result";
import type { Learning } from "@/server/services/learning";
import { videoPath } from "./VideoParts";

const FORM_ID = "playlist-form";

/** The whole playlist: tick any of them, or say which one he's at. */
export function VideosSheet({ open, onClose, learning: { playlist, videos, next }, onChange }: { open: boolean; onClose: () => void; learning: Learning; onChange: () => void }) {
  const toast = useToast();
  const [pending, start] = useTransition();
  const run = (action: () => Promise<ActionResult>) =>
    start(async () => {
      const result = await action();
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  return (
    <Sheet open={open} onClose={onClose} title="All videos" intro={playlist?.title || undefined} detent="large" secondaryAction={{ label: "Change playlist", onClick: () => { onClose(); onChange(); } }}>
      <ListGroup label="Videos">
        {videos.map((video) => (
          <ListRow
            key={video.id}
            leading={
              <button type="button" role="checkbox" aria-checked={video.watched} aria-label={`Watched: ${video.title}`} disabled={pending} onClick={() => run(() => setWatched(video.id, !video.watched))} className="-ml-2 grid size-11 place-items-center rounded-full">
                <TickMark done={video.watched} icon={video.watched ? undefined : <span className="mono text-xs">{video.position}</span>} className="size-7" />
              </button>
            }
            href={videoPath(video.id)}
            chevron={false}
            title={video.title}
            subtitle={video.watched ? "Watched" : video.id === next?.id ? "Next" : undefined}
            trailing={!video.watched && video.id !== next?.id && <Button variant="quiet" size="small" disabled={pending} aria-label={`I’m here: ${video.title}`} onClick={() => run(() => startFrom(video.id))}>I’m here</Button>}
          />
        ))}
      </ListGroup>
    </Sheet>
  );
}

export function PlaylistSheet({ open, onClose, learning }: { open: boolean; onClose: () => void; learning: Learning }) {
  const [saving, setSaving] = useState(false);
  return (
    <Sheet open={open} onClose={onClose} locked={saving} title="Your playlist" primaryAction={{ label: saving ? "Adding…" : "Use this playlist", form: FORM_ID, working: saving }}>
      {open && <PlaylistForm automatic={learning.automatic} saving={saving} setSaving={setSaving} onClose={onClose} />}
    </Sheet>
  );
}

function PlaylistForm({ automatic, saving, setSaving, onClose }: { automatic: boolean; saving: boolean; setSaving: (saving: boolean) => void; onClose: () => void }) {
  const [link, setLink] = useState("");
  const [error, setError] = useState<string>();

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError(undefined);
    setSaving(true);
    const result = await choosePlaylist(link).catch(() => ({ ok: false as const, error: "Couldn’t add it. Check your connection." }));
    setSaving(false);
    if (result.ok) onClose();
    else setError(result.error);
  }

  return (
    <form id={FORM_ID} onSubmit={save} className="flex flex-col gap-3">
      {error && <FieldError>{error}</FieldError>}
      <Field id="playlist-link" label="YouTube playlist link" data-autofocus inputMode="url" autoCapitalize="none" autoComplete="off" required maxLength={500} placeholder="youtube.com/playlist?list=…" value={link} onChange={(e) => setLink(e.target.value)} />
      <p className="text-small text-ink-2">{automatic ? "Its videos come in by themselves, and new ones each day." : "Then ask Claude to add its videos."}</p>
    </form>
  );
}
