"use client";

import { ChevronDown, Download } from "lucide-react";
import { useState, useTransition } from "react";
import { Badge } from "@/components/Badge";
import { Button, buttonClass } from "@/components/Button";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { fieldClass } from "@/components/Field";
import { useToast } from "@/components/Toast";
import { timeAgo } from "@/lib/dates";
import { revokeToken } from "@/server/actions/tokens";
import { linkMetaTrader, setMt5Account } from "@/server/actions/trading";
import type { MetaTraderData } from "@/server/queries";
import { Detail, SecretSheet } from "../integrations/SecretSheet";
import { ActionRow, addedLabel, Row, RowLabel, Section } from "../ui";

/** The add-on for MetaTrader 5, which sends live trades as they close. */
export function MetaTraderSection({ now, address, tokens, connected, accounts }: MetaTraderData) {
  const toast = useToast();
  const [working, setWorking] = useState(false);
  // The token lives only in this state, and only while its sheet is open.
  const [created, setCreated] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<number | null>(null);
  const [pending, start] = useTransition();

  async function make() {
    setWorking(true);
    const result = await linkMetaTrader();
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

  function send(mt5AccountId: number, accountId: number) {
    start(async () => {
      const result = await setMt5Account(mt5AccountId, accountId);
      toast(result.ok ? "New trades go there" : result.error, result.ok ? undefined : { tone: "error" });
    });
  }

  return (
    <>
      <Section title="MetaTrader 5" note="Live trades come in by themselves as they close. The add-on can only read: it never trades.">
        {connected.map((one) => {
          const fitting = accounts.filter((account) => account.currency === one.currency);
          const name = <>{one.server} <span className="mono">··{one.ending}</span></>;
          return (
            <Row key={one.id} className="flex-wrap">
              <span className="min-w-52 flex-1"><RowLabel title={name} note={one.live ? <><span className="mono">{one.trades}</span> {one.trades === 1 ? "trade" : "trades"} · last contact {timeAgo(one.lastSeenAt, now)}</> : "Its trades are left out"} /></span>
              {one.live ? (
                <span className="relative block w-full desk:w-60">
                  <select aria-label={`Trades of ${one.server} ${one.ending} go to`} disabled={pending} value={one.accountId ?? ""} onChange={(event) => send(one.id, Number(event.target.value))} className={`${fieldClass} appearance-none truncate pr-10`}>
                    {fitting.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
                  </select>
                  <ChevronDown aria-hidden strokeWidth={1.8} className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
                </span>
              ) : <Badge tone="dashed">Demo</Badge>}
            </Row>
          );
        })}
        <Row>
          <RowLabel title="The add-on" note="Put it in MetaTrader’s Experts folder" />
          <a href="/metatrader/LifeOS.mq5" download className={buttonClass("quiet", "small")}><Download aria-hidden strokeWidth={1.8} className="size-4.5" />Download</a>
        </Row>
        {tokens.map((token) => (
          <Row key={token.id}>
            <RowLabel title={addedLabel(token.createdAt)} note={token.lastUsedAt ? `Last contact ${timeAgo(token.lastUsedAt, now)}` : "Not connected yet"} />
            <Button variant="quiet" size="small" onClick={() => setRevoking(token.id)}>Revoke</Button>
          </Row>
        ))}
        <ActionRow label={working ? "Making a token…" : "Make a token"} onClick={make} disabled={working} />
      </Section>

      <SecretSheet title="Connect MetaTrader 5" kind="token" secret={created} mask={(token) => `${token.slice(0, 6)}${"•".repeat(24)}${token.slice(-4)}`} onClose={() => setCreated(null)}>
        <Detail label="Where">The add-on’s Inputs → Token</Detail>
        <Detail label="Allow WebRequest for">{address}</Detail>
      </SecretSheet>

      <ConfirmSheet
        open={revoking !== null}
        title="Revoke this token?"
        message="MetaTrader stops sending at once. Trades that came in stay."
        confirmLabel="Revoke token"
        onConfirm={revoke}
        onCancel={() => setRevoking(null)}
      />
    </>
  );
}
