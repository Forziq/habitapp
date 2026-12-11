"use client";

import { useState } from "react";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { useToast } from "@/components/Toast";
import { regenerateCalendarLink } from "@/server/actions/calendar";
import { field, Section } from "./ui";

const button = "min-h-12 w-full rounded-xl bg-bg font-medium text-accent-text disabled:opacity-50";

export function CalendarSection({ calendarUrl }: { calendarUrl: string | null }) {
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  async function generate() {
    setConfirming(false);
    setBusy(true);
    const result = await regenerateCalendarLink();
    setBusy(false);
    if (!result.ok) toast(result.error);
  }

  async function copy() {
    if (!calendarUrl) return;
    try {
      await navigator.clipboard.writeText(calendarUrl);
      toast("Link copied.");
    } catch {
      toast("Couldn't copy the link.");
    }
  }

  return (
    <Section title="Calendar">
      {calendarUrl === null ? (
        <>
          <p className="text-label-2">Subscribe to your tasks in Apple Calendar.</p>
          <button type="button" disabled={busy} onClick={generate} className={button}>
            Create calendar link
          </button>
        </>
      ) : (
        <>
          <input
            readOnly
            aria-label="Calendar link"
            value={calendarUrl}
            onFocus={(e) => e.currentTarget.select()}
            className={`${field} w-full text-sm`}
          />
          <button type="button" onClick={copy} className={button}>Copy</button>
          <a href={calendarUrl} className="flex min-h-12 items-center justify-center rounded-xl bg-bg font-medium text-accent-text">
            Open in Calendar
          </a>
          <button type="button" disabled={busy} onClick={() => setConfirming(true)} className="min-h-12 w-full rounded-xl bg-bg font-medium text-danger disabled:opacity-50">
            Regenerate link
          </button>
        </>
      )}
      <p className="text-sm text-label-2">Tasks with a due date appear as events. Anyone with this link can see your tasks.</p>
      <ConfirmSheet
        open={confirming}
        title="Regenerate link"
        message="The current link stops working, so you'll need to subscribe again on each device."
        confirmLabel="Regenerate link"
        onConfirm={generate}
        onCancel={() => setConfirming(false)}
      />
    </Section>
  );
}
