"use client";

import { Copy } from "lucide-react";
import { IconButton } from "./IconButton";
import { useToast } from "./Toast";

/** A sentence for a chat with Claude, and a button to copy it. */
export function SayToClaude({ sentence, className = "" }: { sentence: string; className?: string }) {
  const toast = useToast();

  async function copy() {
    try {
      await navigator.clipboard.writeText(sentence);
      toast("Copied");
    } catch {
      toast("Couldn’t copy it. Select the text instead.", { tone: "error" });
    }
  }

  return (
    <div className={`row flex items-center gap-2 rounded-field py-1.5 pr-1.5 pl-3.5 ${className}`}>
      <p className="min-w-0 flex-1 text-sm wrap-anywhere">{sentence}</p>
      <IconButton label="Copy the sentence" variant="plain" onClick={copy} icon={<Copy aria-hidden strokeWidth={1.8} className="size-4.5" />} />
    </div>
  );
}
