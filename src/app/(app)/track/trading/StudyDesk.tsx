"use client";

import { ListVideo, Play } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Field, FieldError } from "@/components/Field";
import { Section } from "@/components/Section";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { shortDate, weekdayName } from "@/lib/dates";
import { journalPath } from "@/lib/trading";
import { finishVideo, undoFinish } from "@/server/actions/learning";
import type { JournalViewData } from "@/server/queries";
import type { AccountBalance } from "@/server/services/balances";
import type { Learning, LearnVideo } from "@/server/services/learning";
import { Balances } from "./Balances";
import { LookAgain } from "./LookAgain";
import { NextDaySheet } from "./NextDay";
import { PlaylistSheet, VideosSheet } from "./Videos";

const NOTES_SHOWN = 4;

/** Trading on a day the market is closed: the next video of his playlist, what he took from the others, the next day's plan and one trade to look at again. */
export function StudyDesk({ desk: { closed, learning, looks, opens }, balances, paper }: { desk: NonNullable<JournalViewData["desk"]>; balances: AccountBalance[]; paper: boolean }) {
  const [listing, setListing] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [planning, setPlanning] = useState(false);
  const { notes, rules, next } = learning;
  const day = weekdayName(opens.date);
  const quiet = "glass flex flex-col gap-3.5 rounded-panel p-5 desk:p-6";
  return (
    <>
      <section aria-label="Continue learning" className={`glass side-wash overflow-hidden rounded-hero ${paper ? "border-[1.5px]! border-dashed! border-ink-3!" : ""}`}>
        <Balances accounts={balances} />
        <div className="flex flex-col gap-3.5 p-5 desk:p-6">
          <div className="flex min-h-6 flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
            <h2 className="eyebrow">Continue learning</h2>
            {closed && <Badge>{closed.why === "holiday" ? `Closed · ${closed.name}` : "Market closed"}</Badge>}
          </div>
          {next ? <NextVideo key={next.id} video={next} learning={learning} onList={() => setListing(true)} /> : <NoVideo learning={learning} onChoose={() => setChoosing(true)} onList={() => setListing(true)} />}
        </div>
      </section>

      <div className="flex flex-col gap-5.5 desk:grid desk:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] desk:items-start desk:gap-6">
        <div className="flex min-w-0 flex-col gap-5.5 desk:gap-6">
          <Section label="Your notes" aside={notes.length > NOTES_SHOWN && <Button variant="ghost" size="small" href="/brain/lessons" className="on-field -my-3 -mr-3">All lessons</Button>}>
            <div className={`${quiet} py-2! desk:py-3!`}>
              {notes.length === 0 ? (
                <p className="py-3 text-sm text-ink-2">What you take from each video shows here</p>
              ) : (
                <ul className="divide-y divide-line">
                  {notes.slice(0, NOTES_SHOWN).map((note) => (
                    <li key={note.videoId}>
                      <Link href={note.href} className="-mx-2 flex min-h-14 items-center gap-3 rounded-field px-2 py-2 hover:bg-row">
                        <Badge figure><span className="sr-only">Video </span>{note.position}</Badge>
                        <span className="min-w-0 flex-1 wrap-anywhere">{note.text}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {rules.length > 0 && (
                <div className="border-t border-line pb-2 pt-3.5">
                  <h3 className="eyebrow">Rules to try</h3>
                  <ul className="mt-1.5 flex flex-col gap-1">{rules.map((rule) => <li key={rule.id} className="wrap-anywhere">{rule.name}</li>)}</ul>
                  <p className="text-small mt-1.5 text-ink-2">You mark them on each trade’s page</p>
                </div>
              )}
            </div>
          </Section>
          <Section label={shortDate(opens.date)}>
            <div className={quiet}>
              {opens.plan ? (
                <div>
                  <p className="whitespace-pre-line wrap-anywhere">{opens.plan}</p>
                  <p className="text-small mt-1 text-ink-2">{opens.maxTrades ? <><span className="mono">{opens.maxTrades}</span> {opens.maxTrades === 1 ? "trade" : "trades"} at most</> : "No maximum set"} · filled in when {day} starts</p>
                </div>
              ) : (
                <p className="font-medium">Not planned yet</p>
              )}
              <Button variant="quiet" onClick={() => setPlanning(true)}>{opens.plan ? `Edit ${day}’s plan` : `Plan ${day}`}</Button>
            </div>
          </Section>
        </div>
        <LookAgain trades={looks} />
      </div>

      <Button variant="quiet" href={`${journalPath("futures_forex")}?view=journal`}>Show the usual journal</Button>

      <VideosSheet open={listing} onClose={() => setListing(false)} learning={learning} onChange={() => setChoosing(true)} />
      <PlaylistSheet open={choosing} onClose={() => setChoosing(false)} learning={learning} />
      <NextDaySheet open={planning} onClose={() => setPlanning(false)} session={opens} />
    </>
  );
}

/** Its picture opens it on YouTube. Beside it, what he took from it: the main thing to do here. */
function NextVideo({ video, learning, onList }: { video: LearnVideo; learning: Learning; onList: () => void }) {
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
  }

  return (
    <div className="flex flex-col gap-4 desk:grid desk:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] desk:items-start desk:gap-6">
      <VideoPicture video={video} />
      <div className="flex min-w-0 flex-col gap-3.5">
        <div>
          <h3 className="text-[1.375rem] font-semibold leading-7 tracking-[-0.02em] wrap-anywhere">{video.title}</h3>
          <p className="text-small mt-0.5 text-ink-2">Video <span className="mono">{video.position}</span> · opens on YouTube</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <span aria-hidden className="block h-2 overflow-hidden rounded-full bg-track"><span className="block h-full rounded-full bg-ink transition-[width] duration-(--count)" style={{ width: `${(learning.watched / learning.videos.length) * 100}%` }} /></span>
            <p className="text-small mt-1.5 text-ink-2"><span className="mono">{learning.watched}</span> of <span className="mono">{learning.videos.length}</span> watched</p>
          </div>
          <Button variant="quiet" size="small" onClick={onList}><ListVideo aria-hidden strokeWidth={1.8} className="size-4.5" />All videos</Button>
        </div>
        <form onSubmit={save} className="flex flex-col gap-3.5">
          {error && <FieldError>{error}</FieldError>}
          <Field as="textarea" id="video-note" label="What did you take from it?" rows={2} maxLength={300} placeholder="One line, saved to Brain" value={note} onChange={(e) => setNote(e.target.value)} />
          <Field id="video-rule" label="A rule to try (optional)" maxLength={60} autoComplete="off" value={rule} onChange={(e) => setRule(e.target.value)} />
          <Button type="submit" working={saving}>{saving ? "Saving…" : "Watched, go to the next"}</Button>
        </form>
      </div>
    </div>
  );
}

/** YouTube's picture over a drawn one, which stays when there's no connection. */
function VideoPicture({ video }: { video: LearnVideo }) {
  const [missing, setMissing] = useState(false);
  return (
    <a href={video.url} target="_blank" rel="noreferrer" aria-label={`Watch “${video.title}” on YouTube`} className="look-dark group relative grid aspect-video place-items-center overflow-hidden rounded-row">
      <svg viewBox="0 0 160 90" aria-hidden className="absolute inset-0 size-full">
        <path d="M0 30H160M0 60H160" strokeWidth={0.5} className="stroke-side" opacity={0.35} />
        <path d="M0 70L30 52L52 60L84 30L104 42L160 12" fill="none" strokeWidth={1.4} className="stroke-side" />
      </svg>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {!missing && <img src={`/api/learning/picture/${video.id}`} alt="" onError={() => setMissing(true)} className="absolute inset-0 size-full object-cover" />}
      <span className="relative grid size-16 place-items-center rounded-full bg-accent text-on-accent transition-[scale] duration-fast group-active:scale-95"><Play aria-hidden strokeWidth={1.8} className="ml-1 size-7 fill-current" /></span>
    </a>
  );
}

/** No playlist yet, one whose videos haven't come in, or one that's finished. */
function NoVideo({ learning: { playlist, videos, automatic }, onChoose, onList }: { learning: Learning; onChoose: () => void; onList: () => void }) {
  const [title, line] =
    playlist === null
      ? ["Learn from a playlist", "Paste its YouTube link, and the next video waits for you here on closed days"]
      : videos.length > 0
        ? [`All ${videos.length} watched`, "Pick the next playlist when you’re ready"]
        : ["No videos yet", automatic ? "They come in within a minute" : "Ask Claude: “add the videos of my trading playlist”"];
  return (
    <div className="flex flex-col gap-4 desk:flex-row desk:items-center desk:justify-between">
      <div>
        <p className="text-[1.75rem] font-semibold leading-9 tracking-[-0.02em]">{title}</p>
        <p className="mt-1 text-sm text-ink-2">{line}</p>
      </div>
      <div className="flex gap-2.5">
        {videos.length > 0 && <Button variant="quiet" onClick={onList} className="max-desk:flex-1">All videos</Button>}
        <Button variant={playlist && videos.length === 0 ? "quiet" : "primary"} onClick={onChoose} className="max-desk:flex-1">{playlist ? "Change playlist" : "Add a playlist"}</Button>
      </div>
    </div>
  );
}
