"use client";

import { ImagePlus, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@/components/Button";
import { IconButton } from "@/components/IconButton";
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

/** Pictures that go up when the form is saved. */
export function PickedShots({ files, onChange }: { files: File[]; onChange: (files: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div role="group" aria-label="Screenshots" className="space-y-2">
      <p aria-hidden className="text-label text-ink-3">Screenshots</p>
      {files.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 desk:grid-cols-3">
          {files.map((file, index) => (
            <li key={`${file.name}-${file.lastModified}-${index}`} className="relative">
              <Preview file={file} alt={`Screenshot ${index + 1} to add`} />
              <IconButton
                label={`Remove screenshot ${index + 1}`}
                onClick={() => onChange(files.filter((_, i) => i !== index))}
                icon={<X aria-hidden strokeWidth={1.75} className="size-5" />}
                className="absolute right-1 top-1 bg-surface"
              />
            </li>
          ))}
        </ul>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        aria-label="Choose screenshots"
        className="hidden"
        onChange={(e) => {
          onChange([...files, ...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      <Button variant="quiet" onClick={() => input.current?.click()}>
        <ImagePlus aria-hidden strokeWidth={1.75} className="size-4" />
        Add screenshots
      </Button>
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
  return <img ref={image} alt={alt} className="aspect-video w-full rounded-control border border-line object-cover" />;
}
