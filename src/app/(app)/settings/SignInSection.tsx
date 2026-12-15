"use client";

import * as Sentry from "@sentry/nextjs";
import { startRegistration } from "@simplewebauthn/browser";
import { startTransition, useState } from "react";
import { Button } from "@/components/Button";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { Field } from "@/components/Field";
import { ListRow } from "@/components/ListGroup";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { sentryDsn } from "@/lib/sentry";
import { changePassword, logout } from "@/server/actions/auth";
import { sendTestError } from "@/server/actions/error-reports";
import { passkeyRegistrationOptions, registerPasskey, removePasskey, renamePasskey } from "@/server/actions/passkeys";
import { ActionRow, ROW_BORDER, Row, Section, addedLabel } from "./ui";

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

  return (
    <>
      <Section title="Passkeys" note="Sign in with Face ID, Touch ID or your password manager instead of a password.">
        {passkeys.map((key) => (
          <ListRow
            key={key.id}
            title={key.name}
            subtitle={addedLabel(key.createdAt)}
            onClick={() => {
              setName(key.name);
              setRenaming(key);
            }}
            swipeActions={{ trailing: [{ label: "Remove", tone: "danger", onAction: () => setRemoving(key) }] }}
          />
        ))}
        {passkeys.length === 0 && (
          <Row>
            <p className="text-ink-2">No passkeys yet.</p>
          </Row>
        )}
        <ActionRow
          label="Add a passkey"
          onClick={() => {
            setName("iPhone");
            setAdding(true);
          }}
        />
      </Section>

      <Sheet open={adding} onClose={() => setAdding(false)} title="Add a passkey" primaryAction={{ label: "Continue", form: "passkey-add-form", disabled: busy }}>
        <form id="passkey-add-form" onSubmit={add}>
          <Field id="passkey-name" label="Passkey name" data-autofocus required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        </form>
      </Sheet>

      <Sheet open={renaming !== null} onClose={() => setRenaming(null)} title="Rename passkey" primaryAction={{ label: "Save", form: "passkey-rename-form" }}>
        <form id="passkey-rename-form" onSubmit={rename} className="space-y-4">
          <Field id="passkey-rename" label="Passkey name" data-autofocus required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          <Button variant="danger" onClick={() => setRemoving(renaming)} className="w-full">
            Remove passkey
          </Button>
        </form>
      </Sheet>

      <ConfirmSheet
        open={removing !== null}
        title={`Remove ${removing?.name}?`}
        message="You won't be able to sign in with it any more."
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
      <ListRow title="Change password" onClick={() => setOpen(true)} disclosure />
      <li className="contents">
        <Sheet open={open} onClose={() => setOpen(false)} title="Change password" primaryAction={{ label: "Change", desktopLabel: "Change password", form: "password-form" }}>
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
    <form id="password-form" onSubmit={submit} className="space-y-3.5">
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
      <Button variant="quiet" onClick={() => setAsking(true)} className="text-danger! max-desk:w-full">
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

export function DataSection({ className }: { className?: string }) {
  return (
    <Section title="Data" note="Every habit, tick, task, list and class in one file." className={className}>
      <li className={ROW_BORDER}>
        <a href="/api/export" download className="flex min-h-14 items-center px-3.5 text-accent-text -outline-offset-2 transition-colors duration-fast hover:bg-raised">
          Export everything (JSON)
        </a>
      </li>
    </Section>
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
        <span className="flex-1">Send to Sentry</span>
        <Button variant="ghost" disabled={busy} onClick={sendTest}>Send test</Button>
      </Row>
    </Section>
  );
}
