"use client";

import { ChevronRight, CircleAlert } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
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

type Scope = TokenItem["scope"];

const SCOPE_LABELS: Record<Scope, string> = { read: "Read only", write: "Read and write" };
const DAY_MS = 86_400_000;
const COPIED_MS = 1500;
const API_DOCS = "/api/v1/openapi.json";

const codeClass = "text-data block break-all rounded-control border border-line bg-ground px-3 py-2.5 text-ink";

const dateLabel = (iso: string) => fullDate(instantParts(iso).date);

function ScopeBadge({ scope }: { scope: Scope }) {
  return <Badge tone={scope === "write" ? "warn" : "neutral"}>{SCOPE_LABELS[scope]}</Badge>;
}

type Props = { now: number; tokens: TokenItem[]; revoked: TokenItem[]; mcpUrl: string };

export function IntegrationsView({ now, tokens, revoked, mcpUrl }: Props) {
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
          token.name,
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
          <p className="text-small mt-1 text-ink-2">For Claude Code (MCP), Shortcuts and the REST API at /api/v1.</p>
        </div>
        <Button onClick={startCreating}>Create a token</Button>
      </div>

      {listed.length === 0 ? (
        <Card className="p-4 text-ink-2">No tokens yet. Create one to connect Claude Code or a script.</Card>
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
                    subtitle={token.lastUsedAt ? `Last used ${timeAgo(token.lastUsedAt, now)}` : "Never used"}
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

      <NewTokenSheet created={created} onClose={() => setCreated(null)} />

      <Sheet open={selected !== null} onClose={() => setSelected(null)} title={selected?.name ?? ""} cancelLabel="Done">
        {selected && (
          <div className="space-y-4">
            <dl className="divide-y divide-line">
              <Detail label="Access"><ScopeBadge scope={selected.scope} /></Detail>
              <Detail label="Created">{dateLabel(selected.createdAt)}</Detail>
              <Detail label="Last used">{used(selected)}</Detail>
            </dl>
            <Button variant="danger" onClick={() => setRevoking(selected)} className="w-full">Revoke token</Button>
          </div>
        )}
      </Sheet>

      <ConfirmSheet
        open={revoking !== null}
        title={`Revoke ${revoking?.name}?`}
        message="It stops working at once. This can't be undone, but you can make a new token."
        confirmLabel="Revoke token"
        onConfirm={revoke}
        onCancel={() => setRevoking(null)}
      />
    </div>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="text-small flex min-h-11 items-center justify-between gap-3 py-1.5">
      <dt className="text-ink-2">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

/** Shows a token once. It stays masked until asked, and the sheet can't be swiped away until it's copied. */
function NewTokenSheet({ created, onClose }: { created: { token: string; name: string; scope: Scope } | null; onClose: () => void }) {
  return <NewTokenContent key={created?.token ?? ""} created={created} onClose={onClose} />;
}

function NewTokenContent({ created, onClose }: { created: { token: string; name: string; scope: Scope } | null; onClose: () => void }) {
  const toast = useToast();
  const [shown, setShown] = useState(false);
  const [saved, setSaved] = useState(false);
  const [justCopied, setJustCopied] = useState(false);

  useEffect(() => {
    if (!justCopied) return;
    const timer = setTimeout(() => setJustCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [justCopied]);

  const token = created?.token ?? "";

  async function copy() {
    try {
      await navigator.clipboard.writeText(token);
      setSaved(true);
      setJustCopied(true);
    } catch {
      setShown(true);
      toast("Couldn't copy it. Select the token and copy it by hand.", { tone: "error" });
    }
  }

  return (
    <Sheet open={created !== null} onClose={onClose} title="Your new token" cancelLabel="Done" locked={!saved}>
      <div className="space-y-3.5">
        <p className="text-small flex gap-2.5 rounded-card bg-warn-soft px-3.5 py-3 text-warn">
          <CircleAlert aria-hidden strokeWidth={1.75} className="size-5 shrink-0" />
          Copy it now. You won&apos;t see it again; if you lose it, revoke it and make a new one.
        </p>
        <code data-testid="new-token" className={`${codeClass} ${shown ? "select-all" : ""}`}>
          {shown ? token : `${token.slice(0, 10)}${"•".repeat(24)}${token.slice(-4)}`}
        </code>
        <div className="flex gap-2">
          <Button variant="quiet" onClick={() => setShown(!shown)} className="flex-1">{shown ? "Hide" : "Show"}</Button>
          <Button onClick={copy} className="flex-2">
            <span aria-live="polite">{justCopied ? "Copied" : "Copy token"}</span>
          </Button>
        </div>
        {created && (
          <dl className="divide-y divide-line">
            <Detail label="Name">{created.name}</Detail>
            <Detail label="Access"><ScopeBadge scope={created.scope} /></Detail>
          </dl>
        )}
      </div>
    </Sheet>
  );
}
