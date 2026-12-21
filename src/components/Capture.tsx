"use client";

import { ImagePlus, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { CAPTURE_MAX_LENGTH } from "@/lib/capture";
import { uploadImage } from "@/lib/upload";
import { addCapture, captureUploadUrl } from "@/server/actions/capture";
import { Button } from "./Button";
import { isCockpit } from "./cockpit/AppShell";
import { fieldClass } from "./Field";
import { IconButton } from "./IconButton";
import { Sheet } from "./Sheet";
import { useToast } from "./Toast";

const CaptureContext = createContext<() => void>(() => {});

/** Opens the capture sheet: the + in the tab bar and the desktop header button. */
export function useCapture(): () => void {
  return useContext(CaptureContext);
}

const FORM_ID = "capture-form";

/** One field and Save. Nothing to choose now: it's sorted later in the Inbox. */
export function CaptureProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const cockpit = isCockpit(usePathname()!);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<{ file: File; preview: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const empty = text.trim() === "" && photo === null;
  const show = useCallback(() => setOpen(true), []);

  // The preview's object URL is freed once another photo, or none, takes its place.
  useEffect(() => () => void (photo && URL.revokeObjectURL(photo.preview)), [photo]);

  async function send() {
    if (!photo) return addCapture(text);
    const link = await captureUploadUrl();
    if (!link.ok) return link;
    const uploaded = await uploadImage(link.data.url, photo.file);
    return uploaded.ok ? addCapture(text, uploaded.key) : uploaded;
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving || empty) return;
    setSaving(true);
    const result = await send();
    setSaving(false);
    if (!result.ok) {
      toast(result.error, { tone: "error" });
      return;
    }
    setText("");
    setPhoto(null);
    setOpen(false);
    toast("Saved to Inbox");
  }

  return (
    <CaptureContext.Provider value={show}>
      {children}
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Capture"
        soft={cockpit}
        heading="Get it out of your head"
        primaryAction={{ label: "Save", form: FORM_ID, disabled: saving || empty }}
      >
        <form id={FORM_ID} onSubmit={save}>
          <label htmlFor="capture-text" className="sr-only">
            What&apos;s on your mind?
          </label>
          <textarea
            id="capture-text"
            data-autofocus
            rows={4}
            maxLength={CAPTURE_MAX_LENGTH}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              // ⌘ or Ctrl + Return saves on a keyboard; Return alone starts a new line.
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save(e);
            }}
            placeholder="What's on your mind?"
            className={`${fieldClass} h-auto resize-none py-2.5`}
          />
          <input
            ref={input}
            type="file"
            accept="image/*"
            aria-label="Choose a photo"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) setPhoto({ file, preview: URL.createObjectURL(file) });
              e.target.value = "";
            }}
          />
          {photo ? (
            <div className="mt-3 flex items-start gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.preview} alt="Photo to save" className="h-24 rounded-control border border-line object-cover" />
              <IconButton label="Remove photo" onClick={() => setPhoto(null)} icon={<X aria-hidden strokeWidth={1.75} className="size-5" />} />
            </div>
          ) : (
            <Button variant="quiet" className="mt-3" onClick={() => input.current?.click()}>
              <ImagePlus aria-hidden strokeWidth={1.75} className="size-4" />
              Add a photo
            </Button>
          )}
          {cockpit && (
            <Button type="submit" size="large" disabled={saving || empty} className="mt-4 w-full rounded-xl!">
              Add to inbox
            </Button>
          )}
        </form>
      </Sheet>
    </CaptureContext.Provider>
  );
}
