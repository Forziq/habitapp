"use client";

import { useState } from "react";
import { Button } from "@/components/Button";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { useToast } from "@/components/Toast";
import { regenerateCalendarLink } from "@/server/actions/calendar";
import { ActionRow, Row, Section } from "./ui";

const VISIBLE_CHARACTERS = 3;

/** The link with its secret part hidden, apart from the last characters. */
function masked(url: string): string {
  return url.replace(/([^/]+)\.ics$/, (_, token: string) => `${"•".repeat(8)}${token.slice(-VISIBLE_CHARACTERS)}.ics`);
}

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
      toast("Link copied");
    } catch {
      toast("Couldn't copy the link. Try Add to Calendar instead.", { tone: "error" });
    }
  }

  return (
    <>
      <Section title="Calendar" note="Anyone with this link can see your tasks and classes. Making a new one stops the old one.">
        {calendarUrl === null ? (
          <>
            <Row>
              <p className="text-ink-2">See your classes and the tasks with a due date in Apple Calendar.</p>
            </Row>
            <ActionRow label="Create a calendar link" disabled={busy} onClick={generate} />
          </>
        ) : (
          <>
            <Row className="flex-col items-stretch! gap-2! py-3!">
              <span className="text-small text-ink-2">Subscription link · classes and tasks with a due date</span>
              <span className="text-data break-all text-ink-2">{masked(calendarUrl)}</span>
              <div className="mt-1 flex gap-2">
                <Button variant="quiet" onClick={copy} className="max-desk:flex-1">Copy link</Button>
                <Button variant="quiet" href={calendarUrl} className="max-desk:flex-1">Add to Calendar</Button>
              </div>
            </Row>
            <ActionRow label="Make a new link" tone="danger" disabled={busy} onClick={() => setConfirming(true)} />
          </>
        )}
      </Section>
      <ConfirmSheet
        open={confirming}
        title="Make a new calendar link?"
        message="The current link stops working, so you'll need to subscribe again on each device."
        confirmLabel="Make a new link"
        onConfirm={generate}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
