"use client";

import { ImagePlus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Button } from "@/components/Button";
import { Card, SectionLabel } from "@/components/Card";
import { Field } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { uploadImage } from "@/lib/upload";
import { removeScreenshot, setScreenshotNote } from "@/server/actions/trading";
import type { ActionResult } from "@/server/actions/result";
import type { Screenshot } from "@/server/services/trading-shared";

type UploadLink = () => Promise<ActionResult<{ url: string }>>;

/** Saved screenshots. Tapping one shows it larger, with its comment and a delete button. */
export function ShotGrid({ shots }: { shots: Screenshot[] }) {
  const toast = useToast();
  const [openId, setOpenId] = useState<number | null>(null);
  const shown = shots.find((shot) => shot.id === openId);

  async function remove(id: number) {
    setOpenId(null);
    const result = await removeScreenshot(id);
    if (!result.ok) toast(result.error, { tone: "error" });
  }

  return (
    <>
      {shots.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 desk:grid-cols-3">
          {shots.map((shot, index) => (
            <li key={shot.id}>
              <button type="button" onClick={() => setOpenId(shot.id)} className="block w-full overflow-hidden rounded-control border border-line">
                {/* Signed links change every few minutes, so next/image can't cache them. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={shot.thumb} alt={`Screenshot ${index + 1}${shot.after ? ", after" : ""}`} width={shot.width} height={shot.height} loading="lazy" className="aspect-video w-full object-cover" />
              </button>
              {shot.after && <p className="text-small mt-1 font-semibold">After</p>}
              {shot.note && <p className="text-small mt-1 break-words text-ink-2">{shot.note}</p>}
            </li>
          ))}
        </ul>
      )}
      <Sheet open={shown !== undefined} onClose={() => setOpenId(null)} title="Screenshot" cancelLabel="Close" detent="large">
        {shown && (
          <div className="space-y-3">
            <a href={shown.full} target="_blank" rel="noreferrer" aria-label="Open full size" className="block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={shown.full} alt="Screenshot, larger" width={shown.width} height={shown.height} className="h-auto w-full rounded-control" />
            </a>
            <ShotNote key={shown.id} id={shown.id} note={shown.note} />
            <IconButton label="Delete screenshot" onClick={() => remove(shown.id)} icon={<Trash2 aria-hidden strokeWidth={1.75} className="size-5" />} />
          </div>
        )}
      </Sheet>
    </>
  );
}

/** The screenshots of something saved, and a button that adds more. afterLink adds the ones taken later. */
export function ScreenshotsCard({ shots, link, afterLink }: { shots: Screenshot[]; link: UploadLink; afterLink?: UploadLink }) {
  return (
    <section aria-label="Screenshots" className="space-y-1.5">
      <SectionLabel>Screenshots</SectionLabel>
      <Card className="space-y-3 p-4">
        <ShotGrid shots={shots} />
        <div className="flex flex-wrap gap-2">
          <AddShots label="Add screenshots" inputLabel="Choose screenshots" link={link} />
          {afterLink && <AddShots label="Add an “after” screenshot" inputLabel="Choose “after” screenshots" link={afterLink} />}
        </div>
      </Card>
    </section>
  );
}

function AddShots({ label, inputLabel, link }: { label: string; inputLabel: string; link: UploadLink }) {
  const router = useRouter();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  async function add(files: FileList | null) {
    if (!files?.length) return;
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
    <>
      <input ref={input} type="file" accept="image/*" multiple aria-label={inputLabel} onChange={(e) => add(e.target.files)} className="hidden" />
      <Button variant="quiet" disabled={uploading} onClick={() => input.current?.click()}>
        <ImagePlus aria-hidden strokeWidth={1.75} className="size-4" />
        {uploading ? "Uploading…" : label}
      </Button>
    </>
  );
}

/** The comment on one screenshot. */
function ShotNote({ id, note }: { id: number; note: string | null }) {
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
    <form onSubmit={save} className="space-y-3">
      <Field as="textarea" id="shot-note" label="Comment on this screenshot" rows={2} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
      <Button type="submit" variant="quiet" disabled={pending || text.trim() === (note ?? "")}>Save comment</Button>
    </form>
  );
}
