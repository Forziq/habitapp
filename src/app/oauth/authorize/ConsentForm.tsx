"use client";

import { useState } from "react";
import { Button } from "@/components/Button";
import { SegmentedControl } from "@/components/SegmentedControl";
import { answerConsent } from "@/server/actions/oauth";
import type { TokenScope } from "@/server/services/tokens";
import { ConsentPanel } from "./ConsentPanel";

const ALLOWS: Record<TokenScope, string> = {
  read: "It can see your habits, tasks and settings, but not change them.",
  write: "It can see and change your habits, tasks and settings. Tasks it deletes can be restored for 30 days.",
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
    <ConsentPanel title={`Connect ${clientName}?`} intro={`${clientName} wants to use your Habit account.`}>
      <div>
        {asked === "write" && (
          <SegmentedControl
            name="scope"
            legend="Access"
            options={[{ value: "read", label: "Read only" }, { value: "write", label: "Read and write" }]}
            value={scope}
            onChange={setScope}
            className="mb-2.5"
          />
        )}
        <p aria-live="polite" className="text-small text-ink-2">{ALLOWS[scope]}</p>
      </div>
      <dl className="text-small flex items-center justify-between gap-3 border-y border-line py-3">
        <dt className="text-ink-2">Takes you back to</dt>
        <dd className="min-w-0 break-all text-right font-semibold">{redirectHost}</dd>
      </dl>
      <div className="flex flex-col gap-2.5">
        <Button size="large" disabled={busy} onClick={() => answer(scope)} className="w-full">Allow access</Button>
        <Button size="large" variant="quiet" disabled={busy} onClick={() => answer("refuse")} className="w-full">Don&apos;t allow</Button>
        {error && <p role="alert" className="text-small text-danger">{error}</p>}
      </div>
      <p className="text-small text-ink-3">You can end this at any time in Settings → Integrations.</p>
    </ConsentPanel>
  );
}
