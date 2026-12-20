"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { CAPTURE_MAX_LENGTH } from "@/lib/capture";
import { addCapture } from "@/server/actions/capture";
import { fieldClass } from "./Field";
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
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const show = useCallback(() => setOpen(true), []);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving || text.trim() === "") return;
    setSaving(true);
    const result = await addCapture(text);
    setSaving(false);
    if (!result.ok) {
      toast(result.error, { tone: "error" });
      return;
    }
    setText("");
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
        primaryAction={{ label: "Save", form: FORM_ID, disabled: saving || text.trim() === "" }}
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
        </form>
      </Sheet>
    </CaptureContext.Provider>
  );
}
