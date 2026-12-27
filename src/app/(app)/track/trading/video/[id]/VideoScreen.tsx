"use client";

import { ExternalLink, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type RefObject } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { FieldError, fieldClass } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { clockOf, PLAYER_ORIGIN, playerTime, playerUrl } from "@/lib/learning";
import { addMoment, removeMoment } from "@/server/actions/learning";
import type { VideoViewData } from "@/server/queries";
import type { LearnMoment } from "@/server/services/learning";
import { FinishForm, Poster, videoPath } from "../../VideoParts";

const DESK = "/track/trading?view=desk";

/** One video: it plays here, and what he writes down keeps its moment. */
export function VideoScreen({ video, moments, note, after }: VideoViewData) {
  const router = useRouter();
  const frame = useRef<HTMLIFrameElement>(null);
  const { from, at, listen, play } = usePlayer(frame);
  return (
    <div className="flex flex-col gap-5.5 desk:gap-6">
      <PageHeader
        title={video.title}
        back={{ href: DESK, label: "Study desk" }}
        subtitle={<span className="flex flex-wrap items-center gap-2">Video <span className="mono -ml-1">{video.position}</span>{video.watched && <Badge tone="good">Watched</Badge>}</span>}
      />
      <div className="flex flex-col gap-5.5 desk:grid desk:grid-cols-[minmax(0,1.7fr)_minmax(320px,1fr)] desk:items-start desk:gap-6">
        <div className="flex min-w-0 flex-col gap-5.5 desk:gap-6">
          <section aria-label="Video" className="glass side-wash overflow-hidden rounded-hero p-2.5 desk:p-3">
            {from === null ? (
              <button type="button" aria-label={`Play “${video.title}”`} onClick={() => play(0)} className="block w-full overflow-hidden rounded-row"><Poster video={video} /></button>
            ) : (
              <iframe
                ref={frame}
                title={video.title}
                src={playerUrl(video.youtubeId, from, window.location.origin)}
                onLoad={listen}
                allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
                className="block aspect-video w-full rounded-row"
              />
            )}
            <MomentForm videoId={video.id} at={at} />
          </section>
          <a href={video.url} target="_blank" rel="noreferrer" className="on-field text-small -my-3 inline-flex min-h-11 items-center gap-1.5 self-start text-ink-2 underline underline-offset-4">Won’t play? Open it on YouTube<ExternalLink aria-hidden strokeWidth={1.8} className="size-3.5" /></a>
        </div>

        <div className="flex min-w-0 flex-col gap-5.5 desk:gap-6">
          <Section label="Your notes" aside={moments.length > 0 && <span className="mono">{moments.length}</span>}>
            {moments.length === 0 ? (
              <Card className="p-5"><p className="text-sm text-ink-2">Each note keeps its moment. Tap the time later and the video goes there.</p></Card>
            ) : (
              <ListGroup label="Your notes">{moments.map((moment) => <Moment key={moment.id} moment={moment} onGo={() => play(moment.at)} />)}</ListGroup>
            )}
          </Section>
          <Section label="What you took from it">
            <Card className="p-5">
              {note ? (
                <Link href={note.href} className="-m-2 flex min-h-11 items-center rounded-field p-2 wrap-anywhere hover:bg-row">{note.text}</Link>
              ) : (
                <FinishForm quiet video={video} label={video.watched ? "Save" : after ? "Watched, go to the next" : "Watched"} onDone={() => !video.watched && after && router.push(videoPath(after.id))} />
              )}
            </Card>
          </Section>
          {note && after && <Button variant="quiet" href={videoPath(after.id)}>Next video</Button>}
        </div>
      </div>
    </div>
  );
}

function Moment({ moment, onGo }: { moment: LearnMoment; onGo: () => void }) {
  const toast = useToast();

  async function remove() {
    const result = await removeMoment(moment.id, true);
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast("Note removed", {
      action: {
        label: "Undo",
        onClick: async () => {
          const back = await removeMoment(moment.id, false);
          if (!back.ok) toast(back.error, { tone: "error" });
        },
      },
    });
  }

  return (
    <ListRow
      leading={<button type="button" aria-label={`Go to ${clockOf(moment.at)}`} onClick={onGo} className="mono -ml-2 min-h-11 min-w-18 rounded-field px-2 text-left font-medium text-accent">{clockOf(moment.at)}</button>}
      title={<span className="font-normal">{moment.text}</span>}
      trailing={<IconButton variant="plain" label={`Remove the note at ${clockOf(moment.at)}`} onClick={() => void remove()} icon={<X aria-hidden strokeWidth={1.8} className="size-5" />} className="-mr-2 text-ink-3!" />}
    />
  );
}

/** The time is the player's until he starts writing: the note is about what was said then. It can be typed too. */
function MomentForm({ videoId, at }: { videoId: number; at: number }) {
  const [held, setHeld] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const time = held ?? clockOf(at);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError(undefined);
    setSaving(true);
    const result = await addMoment({ id: videoId, at: time, text }).catch(() => ({ ok: false as const, error: "Couldn’t save it. Check your connection." }));
    setSaving(false);
    if (!result.ok) return setError(result.error);
    pressField();
    setText("");
    setHeld(null);
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-1 pt-2.5">
      <div className="grid grid-cols-[4.75rem_minmax(0,1fr)_auto] gap-2">
        <input aria-label="Time in the video" value={time} inputMode="numeric" autoComplete="off" onChange={(e) => setHeld(e.target.value)} className={`${fieldClass} mono px-2! text-center`} />
        <input
          aria-label="Note at this moment"
          placeholder="Note this moment"
          value={text}
          maxLength={500}
          autoComplete="off"
          enterKeyHint="done"
          onChange={(e) => {
            setText(e.target.value);
            // Emptied again: the time runs on with the video.
            setHeld(e.target.value === "" ? null : time);
          }}
          className={`${fieldClass} min-w-0`}
        />
        <Button type="submit" working={saving}>{saving ? "Saving…" : "Add"}</Button>
      </div>
      {error && <FieldError>{error}</FieldError>}
    </form>
  );
}

/** YouTube's player, spoken to by message, so nothing of YouTube's runs on this page. from: null until he presses play. */
function usePlayer(frame: RefObject<HTMLIFrameElement | null>) {
  const [from, setFrom] = useState<number | null>(null);
  const [at, setAt] = useState(0);

  const tell = (message: object) => frame.current?.contentWindow?.postMessage(JSON.stringify(message), PLAYER_ORIGIN);

  useEffect(() => {
    function hear(event: MessageEvent) {
      if (event.origin !== PLAYER_ORIGIN || event.source !== frame.current?.contentWindow) return;
      const seconds = playerTime(event.data);
      if (seconds !== null) setAt(seconds);
    }
    window.addEventListener("message", hear);
    return () => window.removeEventListener("message", hear);
  }, [frame]);

  return {
    from,
    at,
    /** Once it's there: it only says where it is to a page that asked. */
    listen: () => tell({ event: "listening", id: 1, channel: "widget" }),
    play(seconds: number) {
      setAt(seconds);
      if (from === null) return setFrom(seconds);
      tell({ event: "command", func: "seekTo", args: [seconds, true] });
      tell({ event: "command", func: "playVideo", args: [] });
      frame.current?.scrollIntoView({ block: "nearest" });
    },
  };
}
