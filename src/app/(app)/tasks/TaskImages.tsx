"use client";

import { ImagePlus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/Button";
import { PasteButton } from "@/components/PasteButton";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { uploadImage } from "@/lib/upload";
import { readTaskImages, removeTaskImage, taskImageUploadUrl } from "@/server/actions/tasks";
import type { TaskImage } from "@/server/services/task-images";
import type { TaskItem } from "@/server/services/tasks";

/** Sends pictures to a task's notes, one after the other. Returns what went wrong, or null. */
export async function sendTaskImages(taskId: number, files: File[]): Promise<string | null> {
  try {
    for (const file of files) {
      const link = await taskImageUploadUrl(taskId);
      const result = link.ok ? await uploadImage(link.data.url, file) : link;
      if (!result.ok) return result.error;
    }
    return null;
  } catch {
    return "Couldn’t upload the picture. Check your connection.";
  }
}

/** The pictures in a saved task's notes. They're added and deleted straight away, apart from the form's Save. */
export function TaskImages({ task }: { task: TaskItem }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [images, setImages] = useState<TaskImage[]>(task.images);
  const [uploading, setUploading] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const at = images.findIndex((image) => image.id === openId);
  const shown = images[at];

  async function add(files: File[]) {
    if (files.length === 0 || uploading) return;
    setUploading(true);
    const problem = await sendTaskImages(task.id, files);
    // Some may have gone up before one failed.
    const saved = await readTaskImages(task.id).catch(() => null);
    if (saved?.ok) setImages(saved.data);
    if (problem) toast(problem, { tone: "error" });
    setUploading(false);
  }

  async function remove(id: number) {
    const before = images;
    setOpenId(null);
    setImages(images.filter((image) => image.id !== id));
    const result = await removeTaskImage(id).catch(() => ({ ok: false as const, error: "Couldn’t delete it. Check your connection." }));
    if (result.ok) return;
    setImages(before);
    toast(result.error, { tone: "error" });
  }

  return (
    <div role="group" aria-label="Pictures" className="-mt-1 flex flex-col gap-3">
      {images.length > 0 && (
        <ul className="grid grid-cols-3 gap-3">
          {images.map((image, index) => (
            <li key={image.id}>
              <button type="button" onClick={() => setOpenId(image.id)} className="block w-full overflow-hidden rounded-field border border-line bg-surface">
                {/* Signed links change every few minutes, so next/image can't cache them. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={image.thumb} alt={`Picture ${index + 1}`} width={image.width} height={image.height} loading="lazy" className="h-20 w-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        aria-label="Choose pictures"
        className="hidden"
        onChange={(e) => {
          void add([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      <div className="flex gap-2">
        <Button variant="quiet" size="small" working={uploading} onClick={() => input.current?.click()} className="flex-1">
          <ImagePlus aria-hidden strokeWidth={1.8} className="size-4.5" />
          {uploading ? "Uploading…" : "Add pictures"}
        </Button>
        <PasteButton size="small" label="Paste a picture" disabled={uploading} onImages={(files) => void add(files)} />
      </div>
      <Sheet open={shown !== undefined} onClose={() => setOpenId(null)} title="Picture" intro={images.length > 1 ? `${at + 1} of ${images.length}` : undefined} wide>
        {shown && (
          <div className="flex flex-col gap-4">
            <a href={shown.full} target="_blank" rel="noreferrer" aria-label="Open full size" className="block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={shown.full} alt="Picture, larger" width={shown.width} height={shown.height} className="h-auto max-h-[60dvh] w-full rounded-field border border-line object-contain" />
            </a>
            <Button variant="danger" aria-label="Delete picture" onClick={() => remove(shown.id)}>
              <Trash2 aria-hidden strokeWidth={1.8} className="size-4.5" />
              Delete
            </Button>
          </div>
        )}
      </Sheet>
    </div>
  );
}
