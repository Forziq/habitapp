"use client";

import { Check } from "lucide-react";
import { startTransition, useOptimistic, useState } from "react";
import { startRegistration } from "@simplewebauthn/browser";
import { Button } from "@/components/Button";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { Field, fieldClass } from "@/components/Field";
import { ListRow } from "@/components/ListGroup";
import { Sheet } from "@/components/Sheet";
import { Toggle } from "@/components/Toggle";
import { PageHeader } from "@/components/PageHeader";
import { accentStyle } from "@/lib/accent";
import { useToast } from "@/components/Toast";
import { ActionRow, Row, Section, addedLabel } from "./ui";
import { CalendarSection } from "./CalendarSection";
import { NotificationsSection, type PushDevice } from "./NotificationsSection";
import { changePassword, logout } from "@/server/actions/auth";
import { passkeyRegistrationOptions, registerPasskey, removePasskey, renamePasskey } from "@/server/actions/passkeys";
import { updateSettings } from "@/server/actions/settings";
import type { SettingsInput } from "@/server/services/settings";

type SettingsData = {
  dayEndHour: number;
  morningTime: string;
  morningOn: boolean;
  eveningTime: string;
  eveningOn: boolean;
  accent: string;
};
type PasskeyItem = { id: number; name: string; createdAt: string };

const SWATCHES = [
  ["Blue", "#007aff"],
  ["Green", "#34c759"],
  ["Orange", "#ff9500"],
  ["Red", "#ff3b30"],
  ["Purple", "#af52de"],
  ["Indigo", "#5856d6"],
  ["Pink", "#ff2d55"],
  ["Teal", "#30b0c7"],
] as const;

/** Rewrites the accent variables the app layout rendered into #accent-style. */
function setAccentStyle(hex: string) {
  const style = document.getElementById("accent-style");
  if (style) style.textContent = accentStyle(hex);
}

export function SettingsView({
  settings,
  passkeys,
  notifications,
  calendarUrl,
}: {
  settings: SettingsData;
  passkeys: PasskeyItem[];
  notifications: { publicKey: string | null; devices: PushDevice[] };
  calendarUrl: string | null;
}) {
  const toast = useToast();
  const [current, patch] = useOptimistic(settings, (state, change: SettingsInput) => ({ ...state, ...change }));
  const [signingOut, setSigningOut] = useState(false);

  function save(change: SettingsInput) {
    startTransition(async () => {
      patch(change);
      if (change.accent) setAccentStyle(change.accent);
      const result = await updateSettings(change);
      if (!result.ok) {
        toast(result.error, { tone: "error" });
        if (change.accent) setAccentStyle(settings.accent);
      }
    });
  }

  const accent = current.accent.toLowerCase();

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" />

      <Section title="Day" note="Ticks before this time count for the previous day.">
        <Row className="justify-between">
          <label htmlFor="day-end" className="text-body shrink-0">Day ends at</label>
          <select
            id="day-end"
            value={current.dayEndHour}
            onChange={(e) => save({ dayEndHour: Number(e.target.value) })}
            className={`${fieldClass} w-auto!`}
          >
            {[0, 1, 2, 3, 4, 5, 6].map((h) => (
              <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>
            ))}
          </select>
        </Row>
      </Section>

      <NotificationsSection publicKey={notifications.publicKey} devices={notifications.devices}>
        <SummaryRow
          label="Morning summary"
          on={current.morningOn}
          time={current.morningTime}
          onToggle={(on) => save({ morningOn: on })}
          onTime={(t) => save({ morningTime: t })}
        />
        <SummaryRow
          label="Evening summary"
          on={current.eveningOn}
          time={current.eveningTime}
          onToggle={(on) => save({ eveningOn: on })}
          onTime={(t) => save({ eveningTime: t })}
        />
      </NotificationsSection>

      <section aria-labelledby="section-appearance" className="space-y-2">
        <h2 id="section-appearance" className="text-small px-4 font-semibold text-ink-2">Appearance</h2>
        <div className="space-y-3 rounded-card border border-line bg-surface p-4">
          <div role="radiogroup" aria-label="Accent colour" className="flex flex-wrap gap-3">
            {SWATCHES.map(([name, hex]) => {
              const selected = accent === hex;
              return (
                <button
                  key={hex}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={name}
                  onClick={() => save({ accent: hex })}
                  style={{ backgroundColor: hex }}
                  className={`flex size-11 items-center justify-center rounded-full text-white ${
                    selected ? "outline-2 outline-offset-2 outline-ink" : ""
                  }`}
                >
                  {selected && <Check aria-hidden strokeWidth={3} className="size-5 drop-shadow" />}
                </button>
              );
            })}
          </div>
          <div className="flex min-h-11 items-center justify-between gap-3">
            <label htmlFor="accent-custom" className="text-body">Custom colour</label>
            <input
              id="accent-custom"
              type="color"
              value={current.accent}
              onChange={(e) => save({ accent: e.target.value })}
              className="h-11 w-16 rounded-control border-0 bg-raised p-1"
            />
          </div>
        </div>
      </section>

      <CalendarSection calendarUrl={calendarUrl} />

      <Section title="Connections">
        <ListRow href="/settings/integrations" title="Integrations" subtitle="Tokens for Claude and the API" />
        <ListRow href="/settings/activity" title="Activity" subtitle="Changes made by integrations" />
      </Section>

      <PasskeysSection passkeys={passkeys} />
      <PasswordSection />

      <Section title="Data">
        <li className="border-t border-line first:border-t-0">
          <a href="/api/export" download className="text-body flex min-h-[52px] items-center px-4 text-accent-text">
            Export data (JSON)
          </a>
        </li>
      </Section>

      <ul className="overflow-hidden rounded-card border border-line bg-surface" aria-label="Account">
        <ActionRow label="Sign out" tone="danger" onClick={() => setSigningOut(true)} />
      </ul>
      <ConfirmSheet
        open={signingOut}
        title="Sign out"
        message="You'll need your password or a passkey to sign in again."
        confirmLabel="Sign out"
        onConfirm={() => startTransition(() => logout())}
        onCancel={() => setSigningOut(false)}
      />
    </div>
  );
}

function SummaryRow(props: {
  label: string;
  on: boolean;
  time: string;
  onToggle: (on: boolean) => void;
  onTime: (time: string) => void;
}) {
  const id = props.label.toLowerCase().replace(/\W+/g, "-");
  return (
    <Row className="justify-between">
      <span aria-hidden className="text-body min-w-0">{props.label}</span>
      <div className="flex items-center gap-3">
        <input
          type="time"
          aria-label={`${props.label} time`}
          value={props.time}
          onChange={(e) => e.target.value && props.onTime(e.target.value)}
          className={`${fieldClass} w-auto!`}
        />
        <Toggle id={`${id}-toggle`} label={props.label} checked={props.on} onChange={props.onToggle} />
      </div>
    </Row>
  );
}

function PasskeysSection({ passkeys }: { passkeys: PasskeyItem[] }) {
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
      toast(error instanceof Error && error.name === "NotAllowedError" ? "Passkey setup was cancelled." : "Passkey setup failed.");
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
      <Section title="Passkeys">
        {passkeys.map((key) => (
          <ListRow
            key={key.id}
            title={key.name}
            subtitle={addedLabel(key.createdAt)}
            onClick={() => {
              setName(key.name);
              setRenaming(key);
            }}
            swipeActions={{
              trailing: [
                {
                  label: "Remove",
                  tone: "danger",
                  onAction: () => setRemoving(key),
                },
              ],
            }}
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

      <Sheet
        open={adding}
        onClose={() => setAdding(false)}
        title="Add a passkey"
        primaryAction={{ label: "Continue", form: "passkey-add-form", disabled: busy }}
      >
        <form id="passkey-add-form" onSubmit={add}>
          <Field id="passkey-name" label="Passkey name" data-autofocus required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        </form>
      </Sheet>

      <Sheet
        open={renaming !== null}
        onClose={() => setRenaming(null)}
        title="Rename passkey"
        primaryAction={{ label: "Save", form: "passkey-rename-form" }}
      >
        <form id="passkey-rename-form" onSubmit={rename} className="space-y-4">
          <Field id="passkey-rename" label="Passkey name" data-autofocus required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          <Button variant="danger" onClick={() => setRemoving(renaming)} className="w-full">
            Remove passkey
          </Button>
        </form>
      </Sheet>

      <ConfirmSheet
        open={removing !== null}
        title="Remove passkey"
        message={removing ? `Remove ${removing.name}? You won't be able to sign in with it any more.` : ""}
        confirmLabel="Remove passkey"
        onConfirm={remove}
        onCancel={() => setRemoving(null)}
      />
    </>
  );
}

function PasswordSection() {
  const toast = useToast();
  const [currentPassword, setCurrentPassword] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    const result = await changePassword({ current: currentPassword, next, confirm });
    setBusy(false);
    if (result.ok) {
      setCurrentPassword("");
      setNext("");
      setConfirm("");
      toast("Password changed. Other devices are signed out.");
    } else {
      toast(result.error, { tone: "error" });
    }
  }

  return (
    <section aria-labelledby="section-password" className="space-y-2">
      <h2 id="section-password" className="text-small px-4 font-semibold text-ink-2">Password</h2>
      <form onSubmit={submit} className="space-y-3 rounded-card border border-line bg-surface p-4">
        <Field id="password-current" label="Current" type="password" required autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
        <Field id="password-new" label="New" type="password" required autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
        <Field id="password-confirm" label="Repeat new" type="password" required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        <Button type="submit" variant="quiet" disabled={busy} className="w-full">
          Change password
        </Button>
      </form>
    </section>
  );
}
