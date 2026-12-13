"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/Button";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { Field } from "@/components/Field";
import { ListRow } from "@/components/ListGroup";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { TopBar } from "@/components/TopBar";
import { dublinParts } from "@/lib/day";
import { createToken, revokeToken } from "@/server/actions/tokens";
import type { TokenItem } from "@/server/services/tokens";
import { ActionRow, Row, Section } from "../ui";

type Scope = TokenItem["scope"];

const SCOPE_LABELS: Record<Scope, string> = { read: "Read only", write: "Read and write" };
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Europe/Dublin",
});

/** "12 Dec 2026, 14:05" in Dublin time, built from parts so server and client agree. */
function dateTimeLabel(iso: string): string {
  const instant = new Date(iso);
  const { hour, minute } = dublinParts(instant);
  return `${dateFormat.format(instant)}, ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

const lastUsedLabel = (token: TokenItem) =>
  token.lastUsedAt ? `Last used ${dateTimeLabel(token.lastUsedAt)}` : "Never used";

export function IntegrationsView({ tokens, mcpUrl }: { tokens: TokenItem[]; mcpUrl: string }) {
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [scope, setScope] = useState<Scope>("write");
  const [busy, setBusy] = useState(false);
  // The raw token lives only in this state, and only while its sheet is open.
  const [newToken, setNewToken] = useState<string | null>(null);
  const [selected, setSelected] = useState<TokenItem | null>(null);
  const [revoking, setRevoking] = useState<TokenItem | null>(null);

  const command = `claude mcp add --transport http --scope user habit ${mcpUrl} --header "Authorization: Bearer <token>"`;

  async function copy(text: string, done: string, failed: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast(done);
    } catch {
      toast(failed);
    }
  }

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    const result = await createToken({ name, scope });
    setBusy(false);
    if (result.ok) {
      setNewToken(result.data.token);
      setCreating(false);
    } else {
      toast(result.error);
    }
  }

  async function revoke() {
    if (!revoking) return;
    const token = revoking;
    setRevoking(null);
    setSelected(null);
    const result = await revokeToken(token.id);
    if (!result.ok) toast(result.error);
  }

  return (
    <div className="space-y-6">
      <TopBar title="Integrations" back={{ href: "/settings", label: "Settings" }} />

      <Section
        title="Access tokens"
        note="A token lets another app see your habits and tasks, or change them. Keep it secret."
      >
        {tokens.map((token) => (
          <ListRow
            key={token.id}
            title={token.name}
            subtitle={`${SCOPE_LABELS[token.scope]} · ${lastUsedLabel(token)}`}
            onClick={() => setSelected(token)}
            swipeActions={{
              trailing: [
                {
                  label: "Revoke",
                  icon: <Trash2 aria-hidden strokeWidth={1.75} className="size-5" />,
                  tone: "danger",
                  onAction: () => setRevoking(token),
                },
              ],
            }}
          />
        ))}
        {tokens.length === 0 && (
          <Row>
            <p className="text-label-2">No tokens yet.</p>
          </Row>
        )}
        <ActionRow
          label="Create a token"
          onClick={() => {
            setName("");
            setScope("write");
            setCreating(true);
          }}
        />
      </Section>

      <Section title="Claude Code" note="Replace <token> with a token you've created.">
        <Row className="flex-col items-stretch gap-2 py-3">
          <p className="text-label-2">Run this in a terminal to let Claude Code use your habits and tasks.</p>
          <code className="text-subhead select-all break-all font-mono">{command}</code>
        </Row>
        <Row>
          <Button variant="tinted" onClick={() => copy(command, "Command copied.", "Couldn't copy the command.")}>
            Copy command
          </Button>
        </Row>
      </Section>

      <Sheet
        open={creating}
        onClose={() => setCreating(false)}
        title="Create a token"
        primaryAction={{ label: "Create", form: "token-create-form", disabled: busy }}
      >
        <form id="token-create-form" onSubmit={create} className="space-y-4">
          <Field
            id="token-name"
            label="Name"
            data-autofocus
            required
            maxLength={60}
            placeholder="Claude Code"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <SegmentedControl
            name="token-scope"
            legend="Access"
            options={[
              { value: "read", label: SCOPE_LABELS.read },
              { value: "write", label: SCOPE_LABELS.write },
            ]}
            value={scope}
            onChange={setScope}
          />
        </form>
      </Sheet>

      <Sheet
        open={newToken !== null}
        onClose={() => setNewToken(null)}
        title="Your new token"
        cancelLabel="Done"
      >
        <div className="space-y-4">
          <p className="text-label-2">Copy it now. You won&apos;t be able to see it again.</p>
          <code
            data-testid="new-token"
            className="text-subhead block select-all break-all rounded-xl bg-fill p-3 font-mono"
          >
            {newToken}
          </code>
          <Button
            variant="tinted"
            onClick={() => newToken && copy(newToken, "Token copied.", "Couldn't copy the token.")}
          >
            Copy token
          </Button>
        </div>
      </Sheet>

      <Sheet open={selected !== null} onClose={() => setSelected(null)} title={selected?.name ?? ""} cancelLabel="Close">
        {selected && (
          <div className="space-y-4">
            <dl className="space-y-3">
              <Detail label="Access" value={SCOPE_LABELS[selected.scope]} />
              <Detail label="Created" value={dateTimeLabel(selected.createdAt)} />
              <Detail label="Last used" value={selected.lastUsedAt ? dateTimeLabel(selected.lastUsedAt) : "Never"} />
            </dl>
            <Button variant="destructive" onClick={() => setRevoking(selected)} className="w-full">
              Revoke token
            </Button>
          </div>
        )}
      </Sheet>

      <ConfirmSheet
        open={revoking !== null}
        title="Revoke token"
        message={revoking ? `Revoke ${revoking.name}? Apps using it lose access straight away.` : ""}
        confirmLabel="Revoke token"
        onConfirm={revoke}
        onCancel={() => setRevoking(null)}
      />
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-label-2">{label}</dt>
      <dd className="text-right">{value}</dd>
    </div>
  );
}
