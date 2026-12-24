"use client";

import { useActionState } from "react";
import { Button } from "@/components/Button";
import { LayersMark } from "@/components/shell/icons";
import { openDemo } from "@/server/actions/auth";

/** The demo's way in: no password, and what a visitor should know before going in. */
export function DemoForm({ next }: { next: string }) {
  const [, formAction, pending] = useActionState(openDemo, null);
  return (
    <>
      <LayersMark size={56} />
      <h1 className="text-display">Life OS</h1>
      <form action={formAction} className="glass glass-strong flex w-full flex-col gap-4 rounded-hero p-6">
        <input type="hidden" name="next" value={next} />
        <Button type="submit" working={pending}>{pending ? "Opening…" : "Open the demo"}</Button>
        <p className="text-small text-center text-ink-2">Made-up data, reset every night at 04:00.</p>
      </form>
    </>
  );
}
