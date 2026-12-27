"use client";

import { useState } from "react";
import { Button } from "@/components/Button";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { fieldClass } from "@/components/Field";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { timeAgo } from "@/lib/dates";
import { countdownScript } from "@/server/actions/countdowns";
import { revokeToken } from "@/server/actions/tokens";
import type { AppPasswordItem } from "@/server/services/tokens";
import { ActionRow, addedLabel, Row, RowLabel, Section } from "../ui";

/** One button: the script with its own token in it, ready to paste into Scriptable. */
export function CountdownWidgetSection({ now, widgets }: { now: number; widgets: AppPasswordItem[] }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  // To copy by hand when the browser won't. It has the token in it, so it only lives here.
  const [script, setScript] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<AppPasswordItem | null>(null);

  async function copy() {
    if (busy) return;
    setBusy(true);
    const made = countdownScript().catch(() => ({ ok: false as const, error: "Couldn’t make the script. Check your connection." }));
    // Safari only copies inside the press itself, so it's given a promise of the text rather than the text.
    const text = made.then((result) => {
      if (!result.ok) throw new Error(result.error);
      return new Blob([result.data.script], { type: "text/plain" });
    });
    let copied = false;
    try {
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": text })]);
      copied = true;
    } catch {
      // Said below: the script is shown to copy by hand, or why there is none.
    }
    const result = await made;
    setBusy(false);
    if (!result.ok) return toast(result.error, { tone: "error" });
    if (copied) return toast("Script copied. Paste it into a new script in Scriptable");
    setScript(result.data.script);
  }

  async function revoke() {
    if (!revoking) return;
    setRevoking(null);
    const result = await revokeToken(revoking.id);
    if (!result.ok) toast(result.error, { tone: "error" });
  }

  return (
    <div id="countdown-widget" className="scroll-mt-20">
      <Section title="Countdown widget" note="For your iPhone’s Home Screen, with the free Scriptable app. Each copy has its own token, which can only read your countdowns.">
        {widgets.map((widget) => (
          <Row key={widget.id}>
            <RowLabel title={addedLabel(widget.createdAt)} note={widget.lastUsedAt ? `Last read ${timeAgo(widget.lastUsedAt, now)}` : "Not used yet"} />
            <Button variant="quiet" size="small" aria-label={`Revoke the widget: ${addedLabel(widget.createdAt)}`} onClick={() => setRevoking(widget)}>Revoke</Button>
          </Row>
        ))}
        <ActionRow label={busy ? "Copying…" : "Copy the script"} disabled={busy} onClick={() => void copy()} />
      </Section>
      <Sheet open={script !== null} onClose={() => setScript(null)} title="Copy it by hand" intro="Select all of it, then copy." primaryAction={{ label: "Done", onClick: () => setScript(null) }}>
        {script !== null && <textarea readOnly aria-label="The widget’s script" rows={10} value={script} onFocus={(event) => event.target.select()} className={`${fieldClass} mono text-xs!`} />}
      </Sheet>
      <ConfirmSheet open={revoking !== null} title="Revoke this widget?" message="It stops updating. Copy the script again to put it back." confirmLabel="Revoke" onConfirm={revoke} onCancel={() => setRevoking(null)} />
    </div>
  );
}
