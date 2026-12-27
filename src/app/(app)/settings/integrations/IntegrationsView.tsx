"use client";

import { Activity, ChevronRight, Copy, Plus } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/Badge";
import { Button, buttonClass } from "@/components/Button";
import { Card } from "@/components/Card";
import { Section as SectionBlock } from "@/components/Section";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { Field } from "@/components/Field";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { capitalise, fullDate, instantParts, timeAgo } from "@/lib/dates";
import { createToken, revokeToken } from "@/server/actions/tokens";
import type { AppPasswordItem, TokenItem } from "@/server/services/tokens";
import { PhoneHeader, Row, Section } from "../ui";
import type { ClaudeModule } from "@/lib/claude-access";
import { ClaudeAccessSection } from "./ClaudeAccessSection";
import { CountdownWidgetSection } from "./CountdownWidgetSection";
import { RemindersSection, type RemindersProps } from "./RemindersSection";
import { Detail, SecretSheet, codeClass } from "./SecretSheet";
import { ShortcutsSection } from "./ShortcutsSection";

type Scope = TokenItem["scope"];

const SCOPE_LABELS: Record<Scope, string> = { read: "Read only", write: "Read and write" };
const DAY_MS = 86_400_000;
const API_DOCS = "/api/v1/openapi.json";

const revokeLabel = (token: TokenItem | null) => (token?.signedIn ? "Revoke access" : "Revoke token");
const dateLabel = (iso: string) => fullDate(instantParts(iso).date);

type Props = { now: number; tokens: TokenItem[]; revoked: TokenItem[]; mcpUrl: string; reminders: RemindersProps; widgets: AppPasswordItem[]; claudeModulesOff: ClaudeModule[] };

export function IntegrationsView({ now, tokens, revoked, mcpUrl, reminders, widgets, claudeModulesOff }: Props) {
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [scope, setScope] = useState<Scope>("read");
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

  async function make(name: string, scope: Scope) {
    setBusy(true);
    const result = await createToken({ name, scope });
    setBusy(false);
    if (result.ok) {
      setCreated({ token: result.data.token, name, scope });
      setCreating(false);
    } else {
      toast(result.error, { tone: "error" });
    }
  }

  function create(event: React.FormEvent) {
    event.preventDefault();
    void make(name.trim(), scope);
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
    setScope("read");
    setCreating(true);
  };

  return (
    <div className="flex flex-col gap-6">
      <PhoneHeader title="Integrations" />
      <div className="flex flex-col gap-6 desk:grid desk:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] desk:items-start">
        <ClaudeAccessSection modulesOff={claudeModulesOff} />

        <div className="flex min-w-0 flex-col gap-6">
          <Section
            title="Access tokens"
            note="Nothing is ever deleted for good through a token."
            aside={
              <Button variant="quiet" size="small" onClick={startCreating} className="-my-2">
                <Plus aria-hidden strokeWidth={1.8} className="size-4.5" />
                New token
              </Button>
            }
          >
            {listed.length === 0 && <Row><p className="text-ink-2">No tokens yet. Make one for Claude Code or a script, or add this app as a connector in Claude and sign in.</p></Row>}
            {listed.map((token) =>
              token.revokedAt ? (
                <ListRow key={token.id} title={<span className="text-ink-2">{token.name}</span>} subtitle={`Revoked ${dateLabel(token.revokedAt)}`} after={<Badge>Revoked</Badge>} />
              ) : (
                <ListRow key={token.id} title={token.name} subtitle={`${SCOPE_LABELS[token.scope]} · ${lastUsed(token)}`} disclosure onClick={() => setSelected(token)} />
              ),
            )}
          </Section>

          <ShortcutsSection onMakeToken={() => void make("iPhone Shortcuts", "write")} busy={busy} />

          <CountdownWidgetSection now={now} widgets={widgets} />

          <RemindersSection now={now} {...reminders} />

          <SectionBlock label="Connect Claude Code">
            <Card className="flex flex-col gap-3 p-5">
              <p className="text-sm text-ink-2">Run this in a terminal, with a token you&apos;ve made in place of &lt;token&gt;.</p>
              <code className={`${codeClass} select-all`}>{command}</code>
              <Button variant="quiet" onClick={copyCommand}>
                <Copy aria-hidden strokeWidth={1.8} className="size-4.5" />
                Copy command
              </Button>
            </Card>
          </SectionBlock>
          <SectionBlock label="REST API">
            <Card className="flex flex-col gap-3 p-5">
              <p className="text-sm text-ink-2">Send the token as a Bearer header. Every change shows in Activity.</p>
              <code className={codeClass}>GET /api/v1/habits</code>
              <a href={API_DOCS} target="_blank" rel="noreferrer" className={buttonClass("quiet")}>API docs</a>
            </Card>
          </SectionBlock>

          {older.length > 0 && (
            <section aria-labelledby="revoked-heading">
              <h2 id="revoked-heading">
                <button type="button" aria-expanded={showRevoked} onClick={() => setShowRevoked(!showRevoked)} className="eyebrow flex min-h-11 items-center gap-2.5 rounded-field text-ink-2! hover:text-ink!">
                  <ChevronRight aria-hidden strokeWidth={2} className={`size-4 text-ink transition-transform duration-base ease-standard ${showRevoked ? "rotate-90" : ""}`} />
                  Revoked <span className="mono">{older.length}</span>
                </button>
              </h2>
              {showRevoked && (
                <ListGroup label="Revoked tokens">
                  {older.map((token) => <ListRow key={token.id} title={<span className="text-ink-2">{token.name}</span>} subtitle={`Revoked ${dateLabel(token.revokedAt!)}`} />)}
                </ListGroup>
              )}
            </section>
          )}
        </div>
      </div>

      <Sheet open={creating} onClose={() => setCreating(false)} title="Create a token" primaryAction={{ label: "Create token", form: "token-create-form", working: busy }}>
        <form id="token-create-form" onSubmit={create} className="flex flex-col gap-4">
          <Field id="token-name" label="Name" strong data-autofocus required maxLength={60} placeholder="Where will you use it?" value={name} onChange={(e) => setName(e.target.value)} />
          <SegmentedControl
            name="token-scope"
            legend="Access"
            hideLegend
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
            <Detail label="May">{SCOPE_LABELS[created.scope]}</Detail>
          </>
        )}
      </SecretSheet>

      <Sheet open={selected !== null} onClose={() => setSelected(null)} title={selected?.name ?? ""}>
        {selected && (
          <div className="flex flex-col gap-4">
            <dl className="divide-y divide-line">
              <Detail label="May">{SCOPE_LABELS[selected.scope]}</Detail>
              <Detail label={selected.signedIn ? "Signed in" : "Created"}>{dateLabel(selected.createdAt)}</Detail>
              <Detail label="Last used">{used(selected)}</Detail>
            </dl>
            <Button variant="quiet" href="/settings/activity"><Activity aria-hidden strokeWidth={1.8} className="size-4.5" />See the activity</Button>
            <Button variant="danger" onClick={() => setRevoking(selected)}>{revokeLabel(selected)}</Button>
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
