"use client";

import { Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { IconButton } from "@/components/IconButton";
import { Section } from "@/components/Section";
import { useToast } from "@/components/Toast";
import { regenerateCalendarLink } from "@/server/actions/calendar";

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
      <Section label="My link">
        <Card className="flex flex-col gap-4 p-5 desk:p-6">
          <p className="text-ink-2">Your tasks and classes, in any calendar app.</p>
          {calendarUrl === null ? (
            <Button working={busy} onClick={generate} className="self-start max-desk:self-stretch">{busy ? "Creating…" : "Create a calendar link"}</Button>
          ) : (
            <>
              <div className="flex gap-2.5">
                <span className="mono row flex min-h-12 min-w-0 flex-1 items-center rounded-field px-3.5 text-sm"><span className="truncate">{masked(calendarUrl)}</span></span>
                <IconButton label="Copy link" onClick={copy} icon={<Copy aria-hidden strokeWidth={1.8} className="size-4.5" />} className="size-12!" />
              </div>
              <div className="flex gap-3">
                <Button href={calendarUrl} className="flex-1 px-3!">Add to Calendar</Button>
                <Button variant="quiet" disabled={busy} onClick={() => setConfirming(true)} className="flex-1 px-3!">Make a new link</Button>
              </div>
            </>
          )}
          <p className="text-small text-ink-2">Anyone with this link can see them.</p>
        </Card>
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
