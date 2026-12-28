"use client";

import * as Sentry from "@sentry/nextjs";
import { startRegistration } from "@simplewebauthn/browser";
import { Download, KeyRound, Laptop, Lock, LogOut, Pencil, Plus, Smartphone, Trash2 } from "lucide-react";
import { startTransition, useState } from "react";
import { Badge } from "@/components/Badge";
import { Button, buttonClass } from "@/components/Button";
import { Card } from "@/components/Card";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { Field } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { ListRow } from "@/components/ListGroup";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { sentryDsn } from "@/lib/sentry";
import { changePassword, logout } from "@/server/actions/auth";
import { sendTestError } from "@/server/actions/error-reports";
import { passkeyRegistrationOptions, registerPasskey, removePasskey, renamePasskey } from "@/server/actions/passkeys";
import { Row, RowIcon, RowLabel, Section, addedLabel } from "./ui";

export type PasskeyItem = { id: number; name: string; createdAt: string };

export function PasskeysSection({ passkeys }: { passkeys: PasskeyItem[] }) {
  const toast = useToast();
  const [renaming, setRenaming] = useState<PasskeyItem | null>(null);
  const [removing, setRemoving] = useState<PasskeyItem | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const options = await passkeyRegistrationOptions();
      const response = await startRegistration({ optionsJSON: options });
      const result = await registerPasskey(response, name);
      if (result.ok) setAdding(false);
      else toast(result.error, { tone: "error" });
    } catch (error) {
      if (error instanceof Error && error.name === "NotAllowedError") toast("Passkey setup was cancelled");
      else toast("Passkey setup failed. Try again.", { tone: "error" });
    }
    setBusy(false);
  }

  async function rename(event: React.FormEvent) {
    event.preventDefault();
    if (!renaming) return;
    const result = await renamePasskey(renaming.id, name);
    if (result.ok) setRenaming(null);
    else toast(result.error, { tone: "error" });
  }

  async function remove() {
    if (!removing) return;
    const key = removing;
    setRemoving(null);
    setRenaming(null);
    const result = await removePasskey(key.id);
    if (!result.ok) toast(result.error, { tone: "error" });
  }

  function startAdding() {
    setName("iPhone");
    setAdding(true);
  }

  return (
    <>
      {passkeys.length === 0 ? (
        <Card as="section" hero aria-label="Passkeys" className="flex flex-col gap-4 p-5 desk:max-w-xl desk:p-8">
          <div>
            <h2 className="text-title">Sign in without a password</h2>
            <p className="mt-1 text-sm text-ink-2">A passkey uses Face ID, Touch ID or your password manager.</p>
          </div>
          <Button onClick={startAdding}><KeyRound aria-hidden strokeWidth={1.8} className="size-5" />Add a passkey</Button>
        </Card>
      ) : (
        <Section
          title="Passkeys"
          aside={
            <Button variant="quiet" size="small" aria-label="Add a passkey" onClick={startAdding} className="-my-2">
              <Plus aria-hidden strokeWidth={1.8} className="size-4.5" />
              Add
            </Button>
          }
        >
          {passkeys.map((key) => (
            <ListRow
              key={key.id}
              leading={<RowIcon Icon={/mac|laptop|book/i.test(key.name) ? Laptop : Smartphone} />}
              title={key.name}
              subtitle={addedLabel(key.createdAt)}
              trailing={
                <>
                  <IconButton
                    label={`Rename ${key.name}`}
                    onClick={() => {
                      setName(key.name);
                      setRenaming(key);
                    }}
                    icon={<Pencil aria-hidden strokeWidth={1.8} className="size-4.5" />}
                  />
                  <IconButton label={`Remove ${key.name}`} onClick={() => setRemoving(key)} icon={<Trash2 aria-hidden strokeWidth={1.8} className="size-4.5" />} />
                </>
              }
            />
          ))}
        </Section>
      )}

      <Sheet open={adding} onClose={() => setAdding(false)} title="Add a passkey" primaryAction={{ label: "Continue", form: "passkey-add-form", working: busy }}>
        <form id="passkey-add-form" onSubmit={add}>
          <Field id="passkey-name" label="Passkey name" data-autofocus required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        </form>
      </Sheet>

      <Sheet open={renaming !== null} onClose={() => setRenaming(null)} title="Rename passkey" primaryAction={{ label: "Save", form: "passkey-rename-form" }}>
        <form id="passkey-rename-form" onSubmit={rename}>
          <Field id="passkey-rename" label="Passkey name" data-autofocus required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        </form>
      </Sheet>

      <ConfirmSheet
        open={removing !== null}
        title={`Remove ${removing?.name}?`}
        message={passkeys.length > 1 ? "Your other passkeys and your password still work." : "You'll sign in with your password after this."}
        confirmLabel="Remove passkey"
        onConfirm={remove}
        onCancel={() => setRemoving(null)}
      />
    </>
  );
}

/** A row that opens the password sheet. */
export function PasswordRow() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ListRow leading={<RowIcon Icon={Lock} />} title="Change password" onClick={() => setOpen(true)} disclosure />
      <li className="contents">
        <Sheet open={open} onClose={() => setOpen(false)} title="Change password" primaryAction={{ label: "Change password", form: "password-form" }}>
          <PasswordForm onDone={() => setOpen(false)} />
        </Sheet>
      </li>
    </>
  );
}

function PasswordForm({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string>();

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(undefined);
    const result = await changePassword({ current, next, confirm });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onDone();
    toast("Password changed. Other devices are signed out.");
  }

  return (
    <form id="password-form" onSubmit={submit} className="flex flex-col gap-4">
      <Field id="password-current" label="Current password" type="password" data-autofocus required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
      <Field id="password-new" label="New password" type="password" required autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
      <Field id="password-confirm" label="New password again" type="password" required autoComplete="new-password" error={error} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
    </form>
  );
}

export function SignOutButton() {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Button variant="quiet" onClick={() => setAsking(true)} className="desk:self-start">
        <LogOut aria-hidden strokeWidth={1.8} className="size-4.5" />
        Sign out
      </Button>
      <ConfirmSheet
        open={asking}
        title="Sign out?"
        message="You'll need your password or a passkey to sign in again."
        confirmLabel="Sign out"
        onConfirm={() => startTransition(() => logout())}
        onCancel={() => setAsking(false)}
      />
    </>
  );
}

/** backup: null where there are none to look at. */
export function DataSection({ backup }: { backup: { when: string; late: boolean } | null }) {
  return (
    <>
      <Card as="section" hero aria-label="Export" className="flex flex-col gap-4 p-5 desk:max-w-xl desk:p-8">
        <div>
          <h2 className="text-title">Take everything with you</h2>
          <p className="mt-1 text-sm text-ink-2">All you’ve logged, planned and written in one file. No pictures.</p>
        </div>
        <a href="/api/export" download className={buttonClass()}>
          <Download aria-hidden strokeWidth={1.8} className="size-5" />
          Export everything
        </a>
      </Card>
      {backup && (
        <Section title="Backups" className="desk:max-w-xl">
          <Row>
            <RowLabel title={`Last backup: ${backup.when}`} note="Every night, kept for 30 days" />
            <Badge tone={backup.late ? "warn" : "good"}>{backup.late ? "Late" : "Safe"}</Badge>
          </Row>
        </Section>
      )}
    </>
  );
}

/** Only there once error reports are set up (manual §19). */
export function ErrorReportsSection() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!sentryDsn) return null;

  async function sendTest() {
    setBusy(true);
    Sentry.captureException(new Error("Test error from the browser"));
    const result = await sendTestError();
    setBusy(false);
    if (!result.ok) toast(result.error, { tone: "error" });
    else toast("Sent two test errors, one from this device and one from the server");
  }

  return (
    <Section title="Error reports" note="Errors go to Sentry without cookies, tokens, email addresses or what you typed.">
      <Row>
        <RowLabel title="Send to Sentry" />
        <Button variant="quiet" size="small" disabled={busy} onClick={sendTest}>Send test</Button>
      </Row>
    </Section>
  );
}
