"use client";

import { useState } from "react";
import { Button } from "@/components/Button";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { useToast } from "@/components/Toast";
import { timeAgo } from "@/lib/dates";
import { linkExtension } from "@/server/actions/solana";
import { revokeToken } from "@/server/actions/tokens";
import type { AppPasswordItem } from "@/server/services/tokens";
import { Detail, SecretSheet } from "../integrations/SecretSheet";
import { ActionRow, addedLabel, Row, RowLabel, Section } from "../ui";

/** The token of the Chrome extension, which sends what it saw at a buy and keeps its settings here too. */
export function ExtensionSection({ tokens, address, now }: { tokens: AppPasswordItem[]; address: string; now: number }) {
  const toast = useToast();
  const [working, setWorking] = useState(false);
  // The token lives only in this state, and only while its sheet is open.
  const [created, setCreated] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<number | null>(null);

  async function make() {
    setWorking(true);
    const result = await linkExtension();
    setWorking(false);
    if (!result.ok) return toast(result.error, { tone: "error" });
    setCreated(result.data.token);
  }

  async function revoke() {
    if (revoking === null) return;
    setRevoking(null);
    const result = await revokeToken(revoking);
    if (!result.ok) toast(result.error, { tone: "error" });
  }

  return (
    <>
      <Section title="Chrome extension" note="Puts a screenshot of every buy on its trade.">
        {tokens.map((token) => (
          <Row key={token.id}>
            <RowLabel title={addedLabel(token.createdAt)} note={token.lastUsedAt ? `Last contact ${timeAgo(token.lastUsedAt, now)}` : "Not connected yet"} />
            <Button variant="quiet" size="small" onClick={() => setRevoking(token.id)}>Revoke</Button>
          </Row>
        ))}
        <ActionRow label={working ? "Making a token…" : "Make a token"} onClick={make} disabled={working} />
      </Section>

      <SecretSheet title="Connect the extension" kind="token" secret={created} mask={(token) => `${token.slice(0, 4)}${"•".repeat(24)}${token.slice(-4)}`} onClose={() => setCreated(null)}>
        <Detail label="Where">Extension options → Journal</Detail>
        <Detail label="Journal URL">{address}</Detail>
      </SecretSheet>

      <ConfirmSheet
        open={revoking !== null}
        title="Revoke this token?"
        message="The extension stops sending at once. What it sent stays."
        confirmLabel="Revoke token"
        onConfirm={revoke}
        onCancel={() => setRevoking(null)}
      />
    </>
  );
}
