"use client";

import { useOptimistic, useState, useTransition } from "react";
import { Button } from "@/components/Button";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { Field } from "@/components/Field";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { Toggle } from "@/components/Toggle";
import { timeAgo } from "@/lib/dates";
import { updateSettings } from "@/server/actions/settings";
import { createAppPassword, revokeToken } from "@/server/actions/tokens";
import type { AppPasswordItem } from "@/server/services/tokens";
import { ActionRow, Row, RowLabel, Section } from "../ui";
import { Detail, SecretSheet } from "./SecretSheet";

/** Reminders insists on a user name, but only the password is checked. */
const USER_NAME = "habit";

export type RemindersProps = { passwords: AppPasswordItem[]; habitsList: boolean; server: string };

export function RemindersSection({ now, passwords, habitsList, server }: RemindersProps & { now: number }) {
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  // The password lives only in this state, and only while its sheet is open.
  const [created, setCreated] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<AppPasswordItem | null>(null);
  const [showHabits, setShowHabits] = useOptimistic(habitsList);
  const [, startTransition] = useTransition();

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    const result = await createAppPassword(name);
    setBusy(false);
    if (!result.ok) return toast(result.error, { tone: "error" });
    setCreating(false);
    setCreated(result.data.password);
  }

  async function revoke() {
    if (!revoking) return;
    setRevoking(null);
    const result = await revokeToken(revoking.id);
    if (!result.ok) toast(result.error, { tone: "error" });
  }

  function toggleHabits(on: boolean) {
    startTransition(async () => {
      setShowHabits(on);
      const result = await updateSettings({ habitsInReminders: on });
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  return (
    <>
      <Section title="Apple Reminders" note="Your lists show in Reminders, and what you tick, edit or add there changes here too. One password for each device.">
        <Row>
          <RowLabel title="Show “Habits today” as a list" note="Ones you count stay in the app" />
          <Toggle id="habits-in-reminders" label="Habits today in Reminders" checked={showHabits} onChange={toggleHabits} />
        </Row>
        {passwords.map((password) => (
          <Row key={password.id}>
            <RowLabel title={password.name} note={password.lastUsedAt ? `Last synced ${timeAgo(password.lastUsedAt, now)}` : "Not connected yet"} />
            <Button variant="quiet" size="small" aria-label={`Revoke ${password.name}`} onClick={() => setRevoking(password)}>Revoke</Button>
          </Row>
        ))}
        <ActionRow
          label="Create an app password"
          onClick={() => {
            setName("");
            setCreating(true);
          }}
        />
      </Section>

      <Sheet
        open={creating}
        onClose={() => setCreating(false)}
        title="Create an app password"
        primaryAction={{ label: "Create password", form: "app-password-form", working: busy }}
      >
        <form id="app-password-form" onSubmit={create}>
          <Field id="app-password-name" label="Device" strong data-autofocus required maxLength={60} placeholder="iPhone" value={name} onChange={(e) => setName(e.target.value)} />
        </form>
      </Sheet>

      <SecretSheet
        title="Add it to Reminders"
        kind="password"
        secret={created}
        mask={(password) => password.replace(/[^-]/g, "•")}
        onClose={() => setCreated(null)}
      >
        <Detail label="Server">{server}</Detail>
        <Detail label="User name">{USER_NAME}</Detail>
        <Detail label="iPhone">Settings → Apps → Reminders → Accounts → Add Account → Other</Detail>
        <Detail label="Mac">System Settings → Internet Accounts → Add Other Account → CalDAV</Detail>
      </SecretSheet>

      <ConfirmSheet
        open={revoking !== null}
        title={`Revoke ${revoking?.name}?`}
        message="Reminders on that device stops syncing at once. Your tasks stay in the app."
        confirmLabel="Revoke password"
        onConfirm={revoke}
        onCancel={() => setRevoking(null)}
      />
    </>
  );
}
