"use client";

import { ImagePlus, Plus, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { CAPTURE_MAX_LENGTH } from "@/lib/capture";
import { uploadImage } from "@/lib/upload";
import { addCapture, captureUploadUrl } from "@/server/actions/capture";
import { Button } from "./Button";
import { FieldError, fieldClass } from "./Field";
import { Sheet } from "./Sheet";
import { PasteButton } from "./PasteButton";
import { pressField } from "./shell/press";
import { useToast } from "./Toast";

const CaptureContext = createContext<() => void>(() => {});

/** Opens the capture sheet: the + in the tab bar and the desktop header button. */
export function useCapture(): () => void {
  return useContext(CaptureContext);
}

/** Capture as a button in a desktop header, or where a page has nothing to show yet. */
export function CaptureButton({ label = "Capture", variant, size = "small" }: { label?: string; variant?: "quiet"; size?: "small" | "large" }) {
  const capture = useCapture();
  return (
    <Button variant={variant} size={size} onClick={capture}>
      <Plus aria-hidden strokeWidth={2} className="size-4.5" />
      {label}
    </Button>
  );
}

const FORM_ID = "capture-form";

/** One field and Save. Nothing to choose now: it's sorted later in the Inbox. */
export function CaptureProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<{ file: File; preview: string } | null>(null);
  const [saving, setSaving] = useState(false);
  /** The photo didn't arrive. The note stays, and can go without it. */
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const empty = text.trim() === "" && photo === null;
  const show = useCallback(() => setOpen(true), []);

  // The preview's object URL is freed once another photo, or none, takes its place.
  useEffect(() => () => void (photo && URL.revokeObjectURL(photo.preview)), [photo]);

  function pick(file: File | undefined) {
    if (file) setPhoto({ file, preview: URL.createObjectURL(file) });
    setError(null);
  }

  async function send(withPhoto: boolean) {
    if (!photo || !withPhoto) return addCapture(text);
    const link = await captureUploadUrl();
    if (!link.ok) return link;
    const uploaded = await uploadImage(link.data.url, photo.file);
    return uploaded.ok ? addCapture(text, uploaded.key) : uploaded;
  }

  async function save(withPhoto = true) {
    if (saving || empty) return;
    setSaving(true);
    setError(null);
    const result = await send(withPhoto);
    setSaving(false);
    if (!result.ok) return setError(result.error);
    setText("");
    setPhoto(null);
    setOpen(false);
    pressField();
    toast("Saved to Inbox");
  }

  return (
    <CaptureContext.Provider value={show}>
      {children}
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Capture"
        heading="What’s on your mind?"
        primaryAction={{ label: saving ? (photo ? "Uploading…" : "Saving…") : "Save", form: FORM_ID, working: saving, disabled: empty }}
        secondaryAction={error && photo && text.trim() !== "" ? { label: "Save without it", onClick: () => save(false), disabled: saving } : undefined}
      >
        <form
          id={FORM_ID}
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
          className="flex flex-col gap-3"
        >
          <label htmlFor="capture-text" className="sr-only">What’s on your mind?</label>
          <textarea id="capture-text" data-autofocus rows={3} maxLength={CAPTURE_MAX_LENGTH} value={text} onChange={(e) => setText(e.target.value)} className={`${fieldClass} resize-none py-3`} />
          <input
            ref={input}
            type="file"
            accept="image/*"
            aria-label="Choose a photo"
            className="hidden"
            onChange={(e) => {
              pick(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <div className="flex items-center gap-3">
            {photo ? (
              <span className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo.preview} alt="Photo to save" className="h-24 rounded-field border border-line object-cover" />
                <button type="button" aria-label="Remove photo" onClick={() => setPhoto(null)} className="absolute -right-4 -top-4 grid size-11 place-items-center">
                  <span className="grid size-7 place-items-center rounded-full bg-ink text-surface"><X aria-hidden strokeWidth={2.2} className="size-4" /></span>
                </button>
              </span>
            ) : (
              <>
                <Button variant="quiet" size="small" onClick={() => input.current?.click()}>
                  <ImagePlus aria-hidden strokeWidth={1.8} className="size-4.5" />
                  Add a photo
                </Button>
                <PasteButton size="small" label="Paste a photo" onImages={([file]) => pick(file)} />
              </>
            )}
            {error && <FieldError>{error}</FieldError>}
          </div>
        </form>
      </Sheet>
    </CaptureContext.Provider>
  );
}
