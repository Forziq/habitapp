"use client";

import { ChevronLeft, ChevronRight, ImagePlus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Button } from "@/components/Button";
import { Field } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { PasteButton } from "@/components/PasteButton";
import { Section } from "@/components/Section";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { uploadImage } from "@/lib/upload";
import { removeScreenshot, setScreenshotNote } from "@/server/actions/trading";
import type { ActionResult } from "@/server/actions/result";
import type { Screenshot } from "@/server/services/trading-shared";

/** fromPlan: on a trade's page, a screenshot of the plan behind it. */
type Shot = Screenshot & { fromPlan?: boolean };
type UploadLink = () => Promise<ActionResult<{ url: string }>>;

/** Saved screenshots. Tapping one shows it larger, with its comment and a delete button. lead: the first one gets the width on desktop. */
export function ShotGrid({ shots, lead }: { shots: Shot[]; lead?: boolean }) {
  const [openId, setOpenId] = useState<number | null>(null);
  return (
    <>
      {shots.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 desk:grid-cols-3">
          {shots.map((shot, index) => (
            <li key={shot.id} className={lead && index === 0 ? "col-span-full" : shots.length === 1 ? "col-span-full" : ""}>
              <button type="button" onClick={() => setOpenId(shot.id)} className="block w-full overflow-hidden rounded-field border border-line bg-surface">
                {/* Signed links change every few minutes, so next/image can't cache them. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={lead && index === 0 ? shot.full : shot.thumb} alt={`Screenshot ${index + 1}${shot.after ? ", after" : ""}`} width={shot.width} height={shot.height} loading="lazy" className={`w-full ${lead && index === 0 ? "h-auto max-h-120 object-contain" : "aspect-3/2 object-cover"}`} />
              </button>
              {(shot.fromPlan || shot.after || shot.note) && <p className="text-small mt-1.5 text-ink-2 wrap-anywhere">{[shot.fromPlan && "Plan", shot.after && "After", shot.note].filter(Boolean).join(" · ")}</p>}
            </li>
          ))}
        </ul>
      )}
      <ShotViewer shots={shots} openId={openId} onOpen={setOpenId} />
    </>
  );
}

/** A day's charts as a small pile that opens them. */
export function ShotStack({ shots }: { shots: Shot[] }) {
  const [openId, setOpenId] = useState<number | null>(null);
  if (shots.length === 0) return null;
  return (
    <>
      <button type="button" aria-label={`Open ${shots.length === 1 ? "the chart" : `${shots.length} charts`}`} onClick={() => setOpenId(shots[0].id)} className="relative h-12.5 w-16.5 shrink-0">
        {shots.length > 1 && <span aria-hidden className="absolute right-0 top-0 h-10.5 w-14 rounded-[9px] bg-track" />}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={shots[0].thumb} alt="" className="absolute bottom-0 left-0 h-11 w-14.5 rounded-[9px] border border-line bg-surface object-cover" />
      </button>
      <ShotViewer shots={shots} openId={openId} onOpen={setOpenId} />
    </>
  );
}

function ShotViewer({ shots, openId, onOpen: setOpenId }: { shots: Shot[]; openId: number | null; onOpen: (id: number | null) => void }) {
  const toast = useToast();
  const at = shots.findIndex((shot) => shot.id === openId);
  const shown = shots[at];

  async function remove(id: number) {
    setOpenId(null);
    const result = await removeScreenshot(id);
    if (!result.ok) toast(result.error, { tone: "error" });
  }

  return (
      <Sheet open={shown !== undefined} onClose={() => setOpenId(null)} title="Screenshot" heading={shown?.after ? "After" : "Screenshot"} intro={shots.length > 1 ? `${at + 1} of ${shots.length}` : undefined} wide>
        {shown && (
          <div className="flex flex-col gap-4">
            <a href={shown.full} target="_blank" rel="noreferrer" aria-label="Open full size" className="block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={shown.full} alt="Screenshot, larger" width={shown.width} height={shown.height} className="h-auto max-h-[52dvh] w-full rounded-field border border-line object-contain" />
            </a>
            {shots.length > 1 && (
              <div className="flex justify-between">
                <IconButton label="Previous screenshot" disabled={at === 0} onClick={() => setOpenId(shots[at - 1].id)} icon={<ChevronLeft aria-hidden strokeWidth={1.8} className="size-5" />} />
                <IconButton label="Next screenshot" disabled={at === shots.length - 1} onClick={() => setOpenId(shots[at + 1].id)} icon={<ChevronRight aria-hidden strokeWidth={1.8} className="size-5" />} />
              </div>
            )}
            <ShotNote key={shown.id} id={shown.id} note={shown.note} onDelete={() => remove(shown.id)} />
          </div>
        )}
      </Sheet>
  );
}

/** The screenshots of something saved, and a button that adds more. afterLink adds the ones taken later. */
export function ScreenshotsCard({ shots, link, afterLink, label = "Screenshots", add = "Add screenshots", className }: { shots: Shot[]; link: UploadLink; afterLink?: UploadLink; label?: string; add?: string; className?: string }) {
  return (
    <Section label={label} className={className}>
      <div className="flex flex-col gap-3">
        {shots.length > 0 && <div className="desk:glass desk:rounded-panel desk:p-4"><ShotGrid shots={shots} lead={!afterLink} /></div>}
        <div className="flex flex-wrap gap-3">
          <AddShots label={add} inputLabel="Choose screenshots" pasteLabel="Paste a screenshot" link={link} />
          {afterLink && <AddShots label="Add an “after” screenshot" inputLabel="Choose “after” screenshots" pasteLabel="Paste an “after” screenshot" link={afterLink} />}
        </div>
      </div>
    </Section>
  );
}

function AddShots({ label, inputLabel, pasteLabel, link }: { label: string; inputLabel: string; pasteLabel: string; link: UploadLink }) {
  const router = useRouter();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  async function add(files: File[]) {
    if (files.length === 0) return;
    setUploading(true);
    for (const file of files) {
      const to = await link();
      const result = to.ok ? await uploadImage(to.data.url, file) : to;
      if (!result.ok) {
        toast(result.error, { tone: "error" });
        break;
      }
    }
    setUploading(false);
    if (input.current) input.current.value = "";
    router.refresh();
  }

  return (
    <div className="flex flex-1 gap-2">
      <input ref={input} type="file" accept="image/*" multiple aria-label={inputLabel} onChange={(e) => add([...(e.target.files ?? [])])} className="hidden" />
      <Button variant="quiet" working={uploading} onClick={() => input.current?.click()} className="flex-1 px-3!">
        <ImagePlus aria-hidden strokeWidth={1.8} className="size-4.5" />
        {uploading ? "Uploading…" : label}
      </Button>
      <PasteButton iconOnly label={pasteLabel} disabled={uploading} onImages={add} />
    </div>
  );
}

/** The comment on one screenshot. */
function ShotNote({ id, note, onDelete }: { id: number; note: string | null; onDelete: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [text, setText] = useState(note ?? "");
  const [pending, start] = useTransition();

  function save(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    start(async () => {
      const result = await setScreenshotNote(id, text);
      if (!result.ok) return void toast(result.error, { tone: "error" });
      toast("Comment saved");
      router.refresh();
    });
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-4">
      <Field id="shot-note" label="Comment on this screenshot" maxLength={500} autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="flex gap-3">
        <Button variant="danger" aria-label="Delete screenshot" onClick={onDelete} className="flex-1">
          <Trash2 aria-hidden strokeWidth={1.8} className="size-4.5" />
          Delete
        </Button>
        <Button type="submit" disabled={pending || text.trim() === (note ?? "")} className="flex-1">Save comment</Button>
      </div>
    </form>
  );
}
