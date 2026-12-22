"use client";

import { ClipboardPaste } from "lucide-react";
import { useEffect, useEffectEvent, useRef, type ComponentProps } from "react";
import { Button } from "./Button";
import { useToast } from "./Toast";

/** The paste button a ⌘V is for: the one with the focus, else the first in the open sheet or on the page. */
function pasteTarget(): Element | undefined {
  const focused = document.activeElement;
  const open = [...document.querySelectorAll("dialog[open]")];
  const place = open.find((dialog) => dialog.contains(focused)) ?? open.at(-1) ?? null;
  const buttons = [...document.querySelectorAll("[data-paste]")].filter((button) => button.closest("dialog") === place);
  return buttons.find((button) => button === focused) ?? buttons[0];
}

/** Copied text can bring a picture of itself along, e.g. from a spreadsheet. In a text field the words are meant. */
function meansText(event: ClipboardEvent): boolean {
  const inField = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement;
  return inField && !!event.clipboardData?.getData("text/plain");
}

async function copiedImages(): Promise<File[]> {
  const items = await navigator.clipboard.read();
  const images = items.flatMap((item) => {
    const type = item.types.find((one) => one.startsWith("image/"));
    return type ? [item.getType(type).then((blob) => new File([blob], "Pasted image", { type }))] : [];
  });
  return Promise.all(images);
}

type Props = Pick<ComponentProps<typeof Button>, "size" | "disabled" | "className"> & {
  onImages: (files: File[]) => void;
  /** Its accessible name, starting with "Paste". */
  label: string;
  /** Only the icon, beside a button that says what is added. */
  iconOnly?: boolean;
};

/**
 * Takes the copied image. It stands beside every button that picks one from the device, and where it
 * stands ⌘V works too. The iPhone has no other way to paste a picture.
 */
export function PasteButton({ onImages, label, iconOnly, disabled, size, className = "" }: Props) {
  const toast = useToast();
  const button = useRef<HTMLButtonElement>(null);

  const onPaste = useEffectEvent((event: ClipboardEvent) => {
    const images = [...(event.clipboardData?.files ?? [])].filter((file) => file.type.startsWith("image/"));
    if (images.length === 0 || meansText(event) || pasteTarget() !== button.current) return;
    event.preventDefault();
    if (!disabled) onImages(images);
  });
  useEffect(() => {
    const listener = (event: ClipboardEvent) => onPaste(event);
    document.addEventListener("paste", listener);
    return () => document.removeEventListener("paste", listener);
  }, []);

  async function paste() {
    try {
      const images = await copiedImages();
      if (images.length === 0) return toast("No image copied yet", { tone: "error" });
      onImages(images);
    } catch {
      toast("Couldn’t paste. Allow it when your browser asks.", { tone: "error" });
    }
  }

  return (
    <Button ref={button} data-paste="" variant="quiet" size={size} disabled={disabled} aria-label={label} onClick={paste} className={`${iconOnly ? "px-3.5!" : ""} ${className}`}>
      <ClipboardPaste aria-hidden strokeWidth={1.8} className="size-4.5" />
      {!iconOnly && "Paste"}
    </Button>
  );
}
