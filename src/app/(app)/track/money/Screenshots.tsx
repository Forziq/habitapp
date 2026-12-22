"use client";

import { ImagePlus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { RunButton } from "@/components/Ai";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PasteButton } from "@/components/PasteButton";
import { Section } from "@/components/Section";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { uploadImage } from "@/lib/upload";
import { deleteShot, moneyShotUploadUrl, queueMoneyShot } from "@/server/actions/money";
import type { WaitingShot } from "@/server/services/money-shots";

/** Takes screenshots of a banking app. Each is queued for Claude as it arrives: there is nothing to fill in. */
export function AddScreenshot() {
  const router = useRouter();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  async function add(files: File[]) {
    if (files.length === 0 || uploading) return;
    setUploading(true);
    let sent = 0;
    let problem: string | null = null;
    for (const file of files) {
      const link = await moneyShotUploadUrl().catch(() => ({ ok: false as const, error: "Couldn't upload the image. Check your connection." }));
      const result = link.ok ? await uploadImage(link.data.url, file) : link;
      if (!result.ok) {
        problem = result.error;
        break;
      }
      sent += 1;
    }
    setUploading(false);
    if (sent > 0) {
      router.refresh();
      pressField();
    }
    if (problem) toast(problem, { tone: "error" });
    else toast(sent === 1 ? "Queued for Claude" : `${sent} queued for Claude`);
  }

  return (
    <div className="flex flex-wrap gap-2">
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        aria-label="Choose screenshots of your banking app"
        className="hidden"
        onChange={(event) => {
          void add([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />
      <Button variant="quiet" size="small" working={uploading} onClick={() => input.current?.click()} className="flex-1 desk:flex-none">
        <ImagePlus aria-hidden strokeWidth={1.8} className="size-4.5" />
        {uploading ? "Uploading…" : "Add a screenshot"}
      </Button>
      <PasteButton size="small" label="Paste a screenshot" disabled={uploading} onImages={(files) => void add(files)} />
    </div>
  );
}

/** Screenshots Claude hasn't read yet, and those it couldn't. */
export function WaitingScreenshots({ shots }: { shots: WaitingShot[] }) {
  const toast = useToast();
  const [deleting, setDeleting] = useState<number | null>(null);
  if (shots.length === 0) return null;

  async function run(action: Promise<{ ok: true } | { ok: false; error: string }>) {
    const result = await action;
    if (!result.ok) toast(result.error, { tone: "error" });
  }

  return (
    <Section label="Screenshots">
      <ListGroup label="Screenshots">
        {shots.map((shot) => {
          const name = `${shot.day} ${shot.time}`;
          return (
            <ListRow
              key={shot.id}
              // Signed links change every few minutes, so next/image can't cache them.
              // eslint-disable-next-line @next/next/no-img-element
              leading={<img src={shot.thumb} alt="" className="size-12 rounded-field border border-line object-cover object-top" />}
              title={<>{shot.day} <span className="mono">{shot.time}</span></>}
              subtitle={
                <span className="mt-1 flex flex-col items-start gap-2">
                  {shot.queued ? <Badge tone="queued">Queued for Claude</Badge> : <span className="wrap-anywhere">Not read: {shot.problem ?? "it isn’t queued."}</span>}
                  {shot.queued ? (
                    <RunButton job={{ type: "read_money", targetId: shot.id }} name={name} />
                  ) : (
                    <Button variant="quiet" size="small" aria-label={`Try again: ${name}`} onClick={() => void run(queueMoneyShot(shot.id))}>Try again</Button>
                  )}
                </span>
              }
              trailing={<IconButton variant="plain" label={`Delete the screenshot from ${name}`} onClick={() => setDeleting(shot.id)} icon={<X aria-hidden strokeWidth={1.8} className="size-5" />} />}
            />
          );
        })}
      </ListGroup>
      <ConfirmSheet
        open={deleting !== null}
        title="Delete this screenshot?"
        message="Nothing from it is written down."
        confirmLabel="Delete screenshot"
        onConfirm={() => {
          if (deleting !== null) void run(deleteShot(deleting));
          setDeleting(null);
        }}
        onCancel={() => setDeleting(null)}
      />
    </Section>
  );
}
