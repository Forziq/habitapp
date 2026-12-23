"use client";

import { Pencil } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Field, FieldError } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { pressField } from "@/components/shell/press";
import { Sheet } from "@/components/Sheet";
import { SolanaSync } from "@/components/SolanaSync";
import { useToast } from "@/components/Toast";
import { fullDate } from "@/lib/dates";
import { isWalletAddress, shortAddress } from "@/lib/solana/address";
import { rebuildTrades, restoreTrades, saveWallet } from "@/server/actions/solana";
import type { SolanaStatus } from "@/server/services/solana-sync";
import type { AppPasswordItem } from "@/server/services/tokens";
import type { ImportStatus } from "@/server/services/solana-import";
import { ActionRow, PhoneHeader, Row, RowLabel, Section } from "../ui";
import { ExtensionSection } from "./ExtensionSection";
import { OldJournal } from "./OldJournal";

const FORM = "wallet-form";

/** The wallet whose trades are in the journal: what came in, when, and what was left out. */
export function SolanaView({ status, old, extension, now, today }: {
  status: SolanaStatus;
  old: ImportStatus | null;
  extension: { tokens: AppPasswordItem[]; address: string };
  now: number;
  today: string;
}) {
  const [editing, setEditing] = useState(false);
  const { wallet, counts } = status;
  return (
    <div className="flex flex-col gap-6">
      <PhoneHeader title="Solana wallet" />
      {wallet === null ? (
        <Card as="section" hero aria-label="Add your wallet" className="flex flex-col gap-4 p-5 desk:max-w-xl desk:p-7">
          <h2 className="text-lg font-medium">Add your wallet</h2>
          <WalletForm today={today} />
          <Button type="submit" form={FORM}>Save wallet</Button>
        </Card>
      ) : (
        <>
          <Card as="section" hero aria-label="In the journal" className="flex flex-col gap-3 p-5 desk:p-7">
            <p className="flex flex-wrap items-end gap-x-2">
              <span className="figure-xl leading-none!">{counts.positions.toLocaleString("en-GB")}</span>{" "}
              <span className="text-small pb-1.5 text-ink-2">{counts.positions === 1 ? "trade" : "trades"} from <span className="mono">{counts.transactions.toLocaleString("en-GB")}</span> {counts.transactions === 1 ? "transaction" : "transactions"}</span>
            </p>
            <SolanaSync status={status} now={now} primary />
          </Card>
          <Section title="Wallet">
            <Row>
              <RowLabel title={<span className="mono">{shortAddress(wallet.address)}</span>} note={wallet.from ? `From ${fullDate(wallet.from)}` : "Everything it ever did"} />
              <IconButton label="Change wallet" onClick={() => setEditing(true)} icon={<Pencil aria-hidden strokeWidth={1.8} className="size-4.5" />} />
            </Row>
          </Section>
          <LeftOut counts={counts} />
          <Sheet open={editing} onClose={() => setEditing(false)} title="Change wallet" primaryAction={{ label: "Save", form: FORM }}>
            {editing && <WalletForm today={today} wallet={wallet} onSaved={() => setEditing(false)} />}
          </Sheet>
        </>
      )}
      <OldJournal old={old} />
      <ExtensionSection {...extension} now={now} />
      {wallet && <Rebuild />}
    </div>
  );
}

function WalletForm({ today, wallet, onSaved }: { today: string; wallet?: NonNullable<SolanaStatus["wallet"]>; onSaved?: () => void }) {
  const toast = useToast();
  const [address, setAddress] = useState(wallet?.address ?? "");
  const [from, setFrom] = useState(wallet?.from ?? "");
  const [error, setError] = useState<string>();

  async function save(event: React.FormEvent) {
    event.preventDefault();
    // Checked here first, so a secret pasted by mistake never leaves this page.
    if (!isWalletAddress(address.trim())) {
      setAddress("");
      return setError("That isn't a public address, so it wasn't sent. Never paste a secret key or a seed phrase.");
    }
    setError(undefined);
    const result = await saveWallet(address.trim(), from || null);
    if (!result.ok) return setError(result.error);
    toast("Wallet saved");
    pressField();
    onSaved?.();
  }

  return (
    <form id={FORM} onSubmit={save} noValidate className="flex flex-col gap-4">
      <Field id="wallet-address" label="Public address" strong figure autoComplete="off" autoCapitalize="none" spellCheck={false} value={address} onChange={(e) => setAddress(e.target.value)} aria-invalid={error ? true : undefined} />
      <Field id="wallet-from" label="Bring in from (empty is everything)" type="date" figure max={today} value={from} onChange={(e) => setFrom(e.target.value)} />
      {error && <FieldError>{error}</FieldError>}
    </form>
  );
}

/** Only what there is something to say about. */
function LeftOut({ counts }: { counts: SolanaStatus["counts"] }) {
  const toast = useToast();
  const [working, setWorking] = useState(false);
  const { removed, unsupported, unreadable, orphaned } = counts;
  if (removed + unsupported + unreadable + orphaned === 0) return null;

  async function putBack() {
    setWorking(true);
    const result = await restoreTrades();
    setWorking(false);
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast(`${result.data.restored} put back`);
  }

  const row = (n: number, title: string, note: string) =>
    n > 0 && (
      <Row>
        <RowLabel title={title} note={note} />
        <span className="figure-md">{n}</span>
      </Row>
    );
  return (
    <Section title="Left out">
      {removed > 0 && (
        <Row>
          <RowLabel title={<><span className="mono">{removed}</span> removed by you</>} note="Their notes are kept" />
          <Button variant="quiet" size="small" working={working} onClick={putBack}>{working ? "Working…" : "Put back"}</Button>
        </Row>
      )}
      {row(unsupported, "Other swaps", "Not SOL for a token on Pump.fun or PumpSwap")}
      {row(unreadable, "Couldn’t be read", "A rebuild tries them again")}
      {row(orphaned, "Without a position", "The chain no longer shows a trade there")}
    </Section>
  );
}

function Rebuild() {
  const toast = useToast();
  const [working, setWorking] = useState(false);

  async function rebuild() {
    setWorking(true);
    const result = await rebuildTrades();
    setWorking(false);
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast(`${result.data.positions} ${result.data.positions === 1 ? "trade" : "trades"} rebuilt`);
  }

  return (
    <Section title="A figure looks wrong?" note="Works every trade out again. Your notes and tags stay.">
      <ActionRow label={working ? "Rebuilding…" : "Rebuild trades"} onClick={rebuild} disabled={working} />
    </Section>
  );
}
