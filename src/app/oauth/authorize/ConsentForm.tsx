"use client";

import { useState } from "react";
import { Button } from "@/components/Button";
import { FieldError } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import { answerConsent } from "@/server/actions/oauth";
import type { TokenScope } from "@/server/services/tokens";
import { ConsentPanel } from "./ConsentPanel";

const ALLOWS: Record<TokenScope, string> = {
  read: "It can look at your habits, tasks, sleep and trades, but not change them.",
  write: "It can look at and change your habits, tasks, sleep and trades. Tasks it deletes can be restored for 30 days.",
};

type Props = {
  /** The request as it arrived. The server checks it again with the answer. */
  params: Record<string, string>;
  clientName: string;
  redirectHost: string;
  /** The most the app asked for. */
  scope: TokenScope;
};

export function ConsentForm({ params, clientName, redirectHost, scope: asked }: Props) {
  const [scope, setScope] = useState(asked);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function answer(choice: TokenScope | "refuse") {
    setBusy(true);
    setError(null);
    try {
      const result = await answerConsent({ params, answer: choice });
      // The buttons stay off while the browser leaves for the app.
      if (result.ok) return window.location.assign(result.data);
      setError(result.error);
    } catch {
      setError("Couldn't reach the server. Try again.");
    }
    setBusy(false);
  }

  return (
    <ConsentPanel title={`Connect ${clientName}?`}>
      {asked === "write" && (
        <SegmentedControl name="scope" legend="Access" hideLegend options={[{ value: "read", label: "Read only" }, { value: "write", label: "Read and write" }]} value={scope} onChange={setScope} />
      )}
      <p aria-live="polite" className="text-ink-2">{ALLOWS[scope]}</p>
      <dl className="flex items-center justify-between gap-3 border-t border-line pt-4 text-sm">
        <dt className="text-ink-2">Goes back to</dt>
        <dd className="mono min-w-0 break-all text-right">{redirectHost}</dd>
      </dl>
      <div className="flex gap-3">
        <Button variant="quiet" disabled={busy} onClick={() => answer("refuse")} className="flex-1 px-3!">Don&apos;t allow</Button>
        <Button disabled={busy} onClick={() => answer(scope)} className="flex-1 px-3!">Allow</Button>
      </div>
      {error && <FieldError>{error}</FieldError>}
      <p className="text-small text-center text-ink-2">Change this any time in Settings, Integrations</p>
    </ConsentPanel>
  );
}
