"use client";

import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/Badge";
import { Button, buttonClass } from "@/components/Button";
import { Card, SectionLabel } from "@/components/Card";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { Field } from "@/components/Field";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { DataTable } from "@/components/DataTable";
import { useToast } from "@/components/Toast";
import { capitalise, fullDate, instantParts, timeAgo } from "@/lib/dates";
import { createToken, revokeToken } from "@/server/actions/tokens";
import type { TokenItem } from "@/server/services/tokens";
import { PhoneHeader } from "../ui";
import type { ClaudeModule } from "@/lib/claude-access";
import { ClaudeAccessSection } from "./ClaudeAccessSection";
import { RemindersSection, type RemindersProps } from "./RemindersSection";
import { Detail, SecretSheet, codeClass } from "./SecretSheet";

type Scope = TokenItem["scope"];

const SCOPE_LABELS: Record<Scope, string> = { read: "Read only", write: "Read and write" };
const DAY_MS = 86_400_000;
const API_DOCS = "/api/v1/openapi.json";

const revokeLabel = (token: TokenItem | null) => (token?.signedIn ? "Revoke access" : "Revoke token");
const dateLabel = (iso: string) => fullDate(instantParts(iso).date);

function ScopeBadge({ scope }: { scope: Scope }) {
  return <Badge tone={scope === "write" ? "warn" : "neutral"}>{SCOPE_LABELS[scope]}</Badge>;
}

/** Says which ones came from signing in, because those can't be copied and renew themselves. */
function TokenName({ token }: { token: TokenItem }) {
  return (
    <>
      {token.name}
      <span className="text-small block text-ink-2">Signed in</span>
    </>
  );
}

type Props = { now: number; tokens: TokenItem[]; revoked: TokenItem[]; mcpUrl: string; reminders: RemindersProps; claudeModulesOff: ClaudeModule[] };

export function IntegrationsView({ now, tokens, revoked, mcpUrl, reminders, claudeModulesOff }: Props) {
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [scope, setScope] = useState<Scope>("write");
  const [busy, setBusy] = useState(false);
  // The raw token lives only in this state, and only while its sheet is open.
  const [created, setCreated] = useState<{ token: string; name: string; scope: Scope } | null>(null);
  const [selected, setSelected] = useState<TokenItem | null>(null);
  const [revoking, setRevoking] = useState<TokenItem | null>(null);
  const [showRevoked, setShowRevoked] = useState(false);

  const command = `claude mcp add --transport http --scope user habit ${mcpUrl} --header "Authorization: Bearer <token>"`;
  const used = (token: TokenItem) => (token.lastUsedAt ? capitalise(timeAgo(token.lastUsedAt, now)) : "Never");

  const lastUsed = ({ signedIn, lastUsedAt }: TokenItem) => {
    const text = lastUsedAt ? `last used ${timeAgo(lastUsedAt, now)}` : "never used";
    return signedIn ? `Signed in · ${text}` : capitalise(text);
  };

  // A revoked token stays in place, greyed, for a day, so it's clear what just stopped working.
  const isRecent = (token: TokenItem) => now - Date.parse(token.revokedAt!) < DAY_MS;
  const listed = [...tokens, ...revoked.filter(isRecent)];
  const older = revoked.filter((token) => !isRecent(token));

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    const result = await createToken({ name, scope });
    setBusy(false);
    if (result.ok) {
      setCreated({ token: result.data.token, name: name.trim(), scope });
      setCreating(false);
    } else {
      toast(result.error, { tone: "error" });
    }
  }

  async function revoke() {
    if (!revoking) return;
    const token = revoking;
    setRevoking(null);
    setSelected(null);
    const result = await revokeToken(token.id);
    if (!result.ok) toast(result.error, { tone: "error" });
  }

  async function copyCommand() {
    try {
      await navigator.clipboard.writeText(command);
      toast("Command copied");
    } catch {
      toast("Couldn't copy the command. Select it and copy it by hand.", { tone: "error" });
    }
  }

  const startCreating = () => {
    setName("");
    setScope("write");
    setCreating(true);
  };

  const docsLink = (label: string) => (
    <a href={API_DOCS} target="_blank" rel="noreferrer" className={`${buttonClass("quiet")} max-desk:flex-1`}>{label}</a>
  );

  const tokenRows = (items: TokenItem[]) =>
    items.map((token) => {
      const off = token.revokedAt !== null;
      return {
        key: token.id,
        muted: off,
        cells: [
          token.signedIn ? <TokenName key="name" token={token} /> : token.name,
          <ScopeBadge key="scope" scope={token.scope} />,
          <span key="created" className="text-data">{dateLabel(token.createdAt)}</span>,
          used(token),
          off ? (
            `Revoked ${dateLabel(token.revokedAt!)}`
          ) : (
            <Button key="revoke" variant="ghost" aria-label={`Revoke ${token.name}`} onClick={() => setRevoking(token)} className="-my-2 -mr-2 text-danger!">Revoke</Button>
          ),
        ],
      };
    });

  const columns = [
    { label: "Name", className: "w-[26%]" },
    { label: "Access", className: "w-[20%]" },
    { label: "Created", className: "w-[17%]" },
    { label: "Last used", className: "w-[20%]" },
    { label: "Action", className: "w-[17%]", end: true },
  ];

  return (
    <div className="space-y-4.5">
      <PhoneHeader title="Integrations" subtitle="Let Claude and your scripts read and change your habits and tasks. Nothing is ever deleted for good through a token." />

      <div className="flex items-end justify-between gap-4 max-desk:hidden">
        <div>
          <h2 className="text-title">Access tokens</h2>
          <p className="text-small mt-1 text-ink-2">For Claude Code (MCP), Shortcuts and the REST API at /api/v1. Apps you connect by signing in, such as Claude, are listed too.</p>
        </div>
        <Button onClick={startCreating}>Create a token</Button>
      </div>

      {listed.length === 0 ? (
        <Card className="p-4 text-ink-2">No tokens yet. Create one to connect Claude Code or a script, or add Habit as a connector in Claude and sign in.</Card>
      ) : (
        <>
          <section aria-label="Access tokens" className="space-y-1.5 desk:hidden">
            <SectionLabel>Access tokens</SectionLabel>
            <ListGroup label="Access tokens">
              {listed.map((token) =>
                token.revokedAt ? (
                  <ListRow key={token.id} title={<span className="text-ink-3">{token.name}</span>} subtitle={`Revoked ${dateLabel(token.revokedAt)}`} />
                ) : (
                  <ListRow
                    key={token.id}
                    title={token.name}
                    subtitle={lastUsed(token)}
                    after={<ScopeBadge scope={token.scope} />}
                    disclosure
                    onClick={() => setSelected(token)}
                    swipeActions={{ trailing: [{ label: "Revoke", tone: "danger", onAction: () => setRevoking(token) }] }}
                  />
                ),
              )}
            </ListGroup>
          </section>
          <DataTable label="Access tokens" columns={columns} rows={tokenRows(listed)} className="max-desk:hidden" />
        </>
      )}

      <Button onClick={startCreating} className="w-full desk:hidden">Create a token</Button>

      <div className="grid gap-4 desk:grid-cols-2">
        <Card as="section" aria-label="Connect Claude Code" className="flex flex-col gap-2.5 p-3.5 desk:p-4">
          <h2 className="text-head">Connect Claude Code</h2>
          <code className={`${codeClass} select-all`}>{command}</code>
          <p className="text-small text-ink-2">Run it in a terminal with a token you&apos;ve created in place of &lt;token&gt;.</p>
          <div className="mt-auto flex gap-2">
            <Button variant="quiet" onClick={copyCommand} className="max-desk:flex-1">Copy command</Button>
            <span className="contents desk:hidden">{docsLink("API docs")}</span>
          </div>
        </Card>
        <Card as="section" aria-label="REST API" className="flex flex-col gap-2.5 p-4 max-desk:hidden">
          <h2 className="text-head">REST API</h2>
          <p className="text-small text-ink-2">Send the token as a Bearer header. Every write is logged in Activity, and deleted tasks can be restored for 30 days.</p>
          <code className={codeClass}>GET /api/v1/habits</code>
          <div className="mt-auto flex">{docsLink("Open API docs")}</div>
        </Card>
      </div>

      <ClaudeAccessSection modulesOff={claudeModulesOff} />

      <RemindersSection now={now} {...reminders} />

      {older.length > 0 && (
        <section aria-labelledby="revoked-heading">
          <h2 id="revoked-heading">
            <button
              type="button"
              aria-expanded={showRevoked}
              onClick={() => setShowRevoked(!showRevoked)}
              className="text-label flex min-h-11 items-center gap-1.5 rounded-control px-1 text-ink-3 hover:text-ink"
            >
              <ChevronRight aria-hidden strokeWidth={1.75} className={`size-4 transition-transform duration-base ease-standard ${showRevoked ? "rotate-90" : ""}`} />
              Revoked · {older.length}
            </button>
          </h2>
          {showRevoked && (
            <ListGroup label="Revoked tokens">
              {older.map((token) => (
                <ListRow key={token.id} title={<span className="text-ink-3">{token.name}</span>} subtitle={`Revoked ${dateLabel(token.revokedAt!)}`} />
              ))}
            </ListGroup>
          )}
        </section>
      )}

      <Sheet open={creating} onClose={() => setCreating(false)} title="Create a token" primaryAction={{ label: "Create", desktopLabel: "Create token", form: "token-create-form", disabled: busy }}>
        <form id="token-create-form" onSubmit={create} className="space-y-4">
          <Field id="token-name" label="Name" strong data-autofocus required maxLength={60} placeholder="Claude Code" value={name} onChange={(e) => setName(e.target.value)} />
          <SegmentedControl
            name="token-scope"
            legend="Access"
            options={[{ value: "read", label: SCOPE_LABELS.read }, { value: "write", label: SCOPE_LABELS.write }]}
            value={scope}
            onChange={setScope}
          />
        </form>
      </Sheet>

      <SecretSheet
        title="Your new token"
        kind="token"
        secret={created?.token ?? null}
        mask={(token) => `${token.slice(0, 10)}${"•".repeat(24)}${token.slice(-4)}`}
        onClose={() => setCreated(null)}
      >
        {created && (
          <>
            <Detail label="Name">{created.name}</Detail>
            <Detail label="Access"><ScopeBadge scope={created.scope} /></Detail>
          </>
        )}
      </SecretSheet>

      <Sheet open={selected !== null} onClose={() => setSelected(null)} title={selected?.name ?? ""} cancelLabel="Done">
        {selected && (
          <div className="space-y-4">
            <dl className="divide-y divide-line">
              <Detail label="Access"><ScopeBadge scope={selected.scope} /></Detail>
              <Detail label={selected.signedIn ? "Signed in" : "Created"}>{dateLabel(selected.createdAt)}</Detail>
              <Detail label="Last used">{used(selected)}</Detail>
            </dl>
            <Button variant="danger" onClick={() => setRevoking(selected)} className="w-full">{revokeLabel(selected)}</Button>
          </div>
        )}
      </Sheet>

      <ConfirmSheet
        open={revoking !== null}
        title={`Revoke ${revoking?.name}?`}
        message={
          revoking?.signedIn
            ? "It loses access at once. To use it again, connect it from the app and sign in."
            : "It stops working at once. This can't be undone, but you can make a new token."
        }
        confirmLabel={revokeLabel(revoking)}
        onConfirm={revoke}
        onCancel={() => setRevoking(null)}
      />
    </div>
  );
}
