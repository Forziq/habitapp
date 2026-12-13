"use client";

import { useState } from "react";
import { Button } from "@/components/Button";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { useToast } from "@/components/Toast";
import { regenerateCalendarLink } from "@/server/actions/calendar";
import { ActionRow, Row, Section } from "./ui";

export function CalendarSection({ calendarUrl }: { calendarUrl: string | null }) {
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  async function generate() {
    setConfirming(false);
    setBusy(true);
    const result = await regenerateCalendarLink();
    setBusy(false);
    if (!result.ok) toast(result.error, { tone: "error" });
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
    <>
    <Section title="Calendar" note="Tasks with a due date appear as events. Anyone with this link can see your tasks.">
      {calendarUrl === null ? (
        <>
          <Row>
            <p className="text-ink-2">Subscribe to your tasks in Apple Calendar.</p>
          </Row>
          <ActionRow label="Create calendar link" disabled={busy} onClick={generate} />
        </>
      ) : (
        <>
          <Row className="flex-col items-stretch gap-1">
            <span className="text-small text-ink-2">Calendar link</span>
            <span className="text-control select-all break-all">{calendarUrl}</span>
          </Row>
          <Row className="gap-2">
            <Button variant="quiet" onClick={copy}>Copy link</Button>
            <Button variant="quiet" href={calendarUrl}>Open in Calendar</Button>
          </Row>
          <ActionRow label="New link" tone="danger" disabled={busy} onClick={() => setConfirming(true)} />
        </>
      )}
    </Section>
    <ConfirmSheet
      open={confirming}
      title="Create a new link"
      message="The current link stops working, so you'll need to subscribe again on each device."
      confirmLabel="Create new link"
      onConfirm={generate}
      onCancel={() => setConfirming(false)}
    />
    </>
  );
}
