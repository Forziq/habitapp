"use client";

import { useState } from "react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { useClassChanges } from "@/components/ClassChanges";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { Field } from "@/components/Field";
import { useToast } from "@/components/Toast";
import { timeAgo } from "@/lib/dates";
import { acceptEmptyLink, disconnectLink, refreshLink } from "@/server/actions/class-link";
import type { ActionResult } from "@/server/actions/result";
import type { LinkStatus } from "@/server/services/class-link";

/** Where a timetable link goes in. `quiet` once there's something more important to press. */
export function LinkForm({ url, error, busy, quiet, onChange, onCheck }: { url: string; error?: string; busy: boolean; quiet: boolean; onChange: (url: string) => void; onCheck: () => void }) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onCheck();
      }}
      className="space-y-3.5"
    >
      <Field
        id="timetable-link"
        label="Calendar link of your timetable"
        inputMode="url"
        autoCapitalize="none"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        placeholder="https:// or webcal://"
        value={url}
        error={error}
        onChange={(e) => onChange(e.target.value)}
      />
      <p className="text-small text-ink-2">
        Your classes then follow the link, and you can still edit them. Anyone with the link can read your timetable, so it&apos;s stored encrypted and not shown again.
      </p>
      <Button type="submit" variant={quiet ? "quiet" : "primary"} disabled={busy || url.trim() === ""} className="max-desk:w-full">{busy ? "Checking…" : "Check link"}</Button>
    </form>
  );
}

/** The link the timetable follows: how it's doing, and what can be done about it. */
export function LinkCard({ link, now }: { link: LinkStatus; now: number }) {
  const toast = useToast();
  const { review } = useClassChanges();
  const [busy, setBusy] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  async function update() {
    setBusy(true);
    const result = await refreshLink();
    setBusy(false);
    if (!result.ok) return toast(result.error, { tone: "error" });
    const { error, changes } = result.data;
    if (error) return toast(error, { tone: "error" });
    if (changes === 0) return toast("Your timetable is up to date");
    toast(`${changes} ${changes === 1 ? "change" : "changes"} to review`, { action: { label: "Review", onClick: review } });
  }

  async function run(action: () => Promise<ActionResult>, done: string) {
    setDisconnecting(false);
    setBusy(true);
    const result = await action();
    setBusy(false);
    toast(result.ok ? done : result.error, result.ok ? undefined : { tone: "error" });
  }

  return (
    <>
      <Card as="section" aria-label="Timetable link" className="space-y-3.5 p-4">
        <div className="space-y-1">
          <h2 className="text-head break-words">Following {link.host || "your timetable link"}</h2>
          <p className="text-small text-ink-2">
            {link.lastFetchedAt ? `${link.classes} ${link.classes === 1 ? "class" : "classes"}, updated ${timeAgo(link.lastFetchedAt, now)}. It's checked every half hour.` : "Not read yet. That takes about a minute."}
          </p>
          {link.skipped > 0 && <p className="text-small text-ink-2">{link.skipped === 1 ? "1 event isn't" : `${link.skipped} events aren't`} a class with a start and an end, so {link.skipped === 1 ? "it's" : "they're"} left out.</p>}
          {link.error && <p role="alert" className="text-small text-danger">{link.error}</p>}
        </div>
        {link.foundEmpty && (
          <Button variant="quiet" disabled={busy} onClick={() => run(acceptEmptyLink, "Classes removed from today on")} className="w-full">Remove them from today on</Button>
        )}
        <div className="flex gap-2">
          <Button variant="danger" disabled={busy} onClick={() => setDisconnecting(true)} className="flex-1">Disconnect</Button>
          <Button variant="quiet" disabled={busy} onClick={update} className="flex-1">Update now</Button>
        </div>
      </Card>
      <ConfirmSheet
        open={disconnecting}
        tone="choice"
        title="Disconnect the timetable link?"
        message="Keep its classes without updates, or take them off from today on? Earlier weeks stay either way."
        confirmLabel="Keep the classes"
        onConfirm={() => void run(() => disconnectLink(true), "Link disconnected, classes kept")}
        alternative={{ label: "Remove the classes", onClick: () => void run(() => disconnectLink(false), "Link disconnected, classes removed") }}
        onCancel={() => setDisconnecting(false)}
      />
    </>
  );
}
