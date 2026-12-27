"use client";

import { startTransition } from "react";
import { useToast } from "@/components/Toast";
import type { ActionResult } from "@/server/actions/result";

/** Shows a change at once, saves it, and says so when it couldn't be. */
export function useSave() {
  const toast = useToast();
  return (show: () => void, send: () => Promise<ActionResult>, said?: string) => {
    startTransition(async () => {
      show();
      const result = await send().catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Try again." }));
      if (!result.ok) toast(result.error, { tone: "error" });
      else if (said) toast(said);
    });
  };
}
