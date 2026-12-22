"use client";

import { CircleAlert, Link2 } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/Badge";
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
      className="glass flex flex-col gap-4 rounded-panel p-5 desk:p-6"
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
        Your classes follow the link and changes show up here for you to approve. It&apos;s stored encrypted and not shown again.
      </p>
      <Button type="submit" variant={quiet ? "quiet" : "primary"} working={busy} disabled={url.trim() === ""}>{busy ? "Checking…" : "Check link"}</Button>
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
      <Card as="section" hero aria-label="Timetable link" className="flex flex-col gap-5 p-5 desk:p-7">
        <div className="flex items-start gap-3">
          <Link2 aria-hidden strokeWidth={1.8} className="mt-0.5 size-5 shrink-0" />
          <div className="min-w-0 flex-1">
            <h2 className="font-medium wrap-anywhere">{link.host || "Your timetable link"}</h2>
            <p className="text-small text-ink-2">{link.lastFetchedAt ? `Updated ${timeAgo(link.lastFetchedAt, now)}, checked every half hour` : "Not read yet. That takes about a minute."}</p>
          </div>
          {!link.error && <Badge tone="good">Following</Badge>}
        </div>
        {link.error && (
          <p role="alert" className="flex gap-2 text-sm text-danger">
            <CircleAlert aria-hidden strokeWidth={1.8} className="mt-px size-4.5 shrink-0" />
            {link.error}
          </p>
        )}
        {link.lastFetchedAt && (
          <p className="flex items-baseline gap-3">
            <span className="figure-xl">{link.classes}</span>
            <span className="text-sm text-ink-2">{link.classes === 1 ? "class" : "classes"} from it{link.skipped > 0 && `, ${link.skipped} left out without a start and an end`}</span>
          </p>
        )}
        {link.foundEmpty && <Button variant="quiet" disabled={busy} onClick={() => run(acceptEmptyLink, "Classes removed from today on")}>Remove them from today on</Button>}
        <div className="flex gap-3">
          <Button disabled={busy} onClick={update} className="flex-1 px-3!">Update now</Button>
          <Button variant="quiet" disabled={busy} onClick={() => setDisconnecting(true)} className="flex-1 px-3!">Disconnect</Button>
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
