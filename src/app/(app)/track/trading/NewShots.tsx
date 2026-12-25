"use client";

import { ImagePlus, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { PasteButton } from "@/components/PasteButton";
import { uploadImage } from "@/lib/upload";
import { newScreenshotUploadUrl } from "@/server/actions/trading";
import type { NewImage } from "@/server/services/trading-shared";

type Uploads = { ok: true; images: NewImage[] } | { ok: false; error: string };

/**
 * Uploads the pictures of a form before it's saved, so a plan or trade can be a screenshot alone.
 * One that has gone up isn't sent again when the form is saved a second time.
 */
export function useNewShots() {
  const sent = useRef(new Map<File, NewImage>());
  return async function upload(files: File[]): Promise<Uploads> {
    try {
      for (const file of files) {
        if (sent.current.has(file)) continue;
        const link = await newScreenshotUploadUrl();
        const result = link.ok ? await uploadImage(link.data.url, file) : link;
        if (!result.ok) return { ok: false, error: `${result.error} Nothing is saved yet.` };
        const { key, width, height } = result;
        sent.current.set(file, { key, width, height });
      }
    } catch {
      return { ok: false, error: "Couldn't upload the image. Check your connection. Nothing is saved yet." };
    }
    return { ok: true, images: files.map((file) => sent.current.get(file)!) };
  };
}

/** Pictures that go up when the form is saved. noun: what they are called there. */
export function PickedShots({ files, onChange, noun = "screenshot" }: { files: File[]; onChange: (files: File[]) => void; noun?: "screenshot" | "picture" }) {
  const name = noun.replace(/^./, (letter) => letter.toUpperCase());
  const input = useRef<HTMLInputElement>(null);
  return (
    <div role="group" aria-label={`${name}s`} className="grid grid-cols-3 gap-3">
      {files.map((file, index) => (
        <div key={`${file.name}-${file.lastModified}-${index}`} className="relative">
          <Preview file={file} alt={`${name} ${index + 1} to add`} />
          <button type="button" aria-label={`Remove ${noun} ${index + 1}`} onClick={() => onChange(files.filter((_, i) => i !== index))} className="absolute -right-3 -top-3 grid size-11 place-items-center">
            <span className="grid size-7 place-items-center rounded-full bg-ink text-surface"><X aria-hidden strokeWidth={2.2} className="size-4" /></span>
          </button>
        </div>
      ))}
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        aria-label={`Choose ${noun}s`}
        className="hidden"
        onChange={(e) => {
          onChange([...files, ...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      <div className={`col-span-3 flex gap-2 ${files.length === 0 ? "min-h-20" : ""}`}>
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-field border border-dashed border-ink-3 px-3 text-sm font-medium transition-colors duration-fast hover:border-accent"
        >
          <ImagePlus aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0" />
          Add {noun}s
        </button>
        <PasteButton size="small" label={`Paste ${noun}s`} onImages={(pasted) => onChange([...files, ...pasted])} />
      </div>
    </div>
  );
}

function Preview({ file, alt }: { file: File; alt: string }) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    if (image.current) image.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={image} alt={alt} className="h-20 w-full rounded-field border border-line object-cover" />;
}
