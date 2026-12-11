"use client";

import { startTransition, useOptimistic, useState, type ReactNode } from "react";
import { startRegistration } from "@simplewebauthn/browser";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { changePassword, logout } from "@/server/actions/auth";
import { passkeyRegistrationOptions, registerPasskey, removePasskey, renamePasskey } from "@/server/actions/passkeys";
import { updateSettings, type SettingsInput } from "@/server/actions/settings";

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

const field = "min-h-12 rounded-xl border border-separator bg-background px-4";

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = `section-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section aria-labelledby={id} className="space-y-2">
      <h2 id={id} className="px-1 text-sm font-semibold uppercase tracking-wide text-muted">{title}</h2>
      <div className="space-y-3 rounded-2xl bg-surface p-4">{children}</div>
    </section>
  );
}

function addedLabel(iso: string): string {
  return `Added ${new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Europe/Dublin",
  }).format(new Date(iso))}`;
}

export function SettingsView({ settings, passkeys }: { settings: SettingsData; passkeys: PasskeyItem[] }) {
  const toast = useToast();
  const [current, patch] = useOptimistic(settings, (state, change: SettingsInput) => ({ ...state, ...change }));

  function save(change: SettingsInput) {
    startTransition(async () => {
      patch(change);
      if (change.accent) document.documentElement.style.setProperty("--accent", change.accent);
      const result = await updateSettings(change);
      if (!result.ok) {
        toast(result.error);
        if (change.accent) document.documentElement.style.setProperty("--accent", settings.accent);
      }
    });
  }

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold">Settings</h1>

      <Section title="Day">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="day-end" className="font-medium">Day ends at</label>
          <select
            id="day-end"
            value={current.dayEndHour}
            onChange={(e) => save({ dayEndHour: Number(e.target.value) })}
            className={field}
          >
            {[0, 1, 2, 3, 4, 5, 6].map((h) => (
              <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>
            ))}
          </select>
        </div>
        <p className="text-sm text-muted">Ticks before this time count for the previous day.</p>
      </Section>

      <Section title="Reminders">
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
        <p className="text-sm text-muted">Notifications are set up in a later update.</p>
      </Section>

      <Section title="Appearance">
        <div role="group" aria-label="Accent colour" className="flex flex-wrap items-center gap-3">
          {SWATCHES.map(([name, hex]) => (
            <button
              key={hex}
              type="button"
              aria-label={name}
              aria-pressed={current.accent.toLowerCase() === hex}
              onClick={() => save({ accent: hex })}
              style={{ backgroundColor: hex }}
              className={`size-11 rounded-full ${
                current.accent.toLowerCase() === hex ? "ring-2 ring-foreground ring-offset-2 ring-offset-surface" : ""
              }`}
            />
          ))}
          <label className="flex min-h-11 items-center gap-2 text-sm text-muted">
            Custom colour
            <input
              type="color"
              value={current.accent}
              onChange={(e) => save({ accent: e.target.value })}
              className="size-11 rounded-full border-0 bg-transparent p-0"
            />
          </label>
        </div>
      </Section>

      <PasskeysSection passkeys={passkeys} />
      <PasswordSection />

      <Section title="Data">
        <a href="/api/export" download className="flex min-h-12 items-center justify-center rounded-xl bg-background font-medium text-accent">
          Export data (JSON)
        </a>
      </Section>

      <Section title="Calendar">
        <p className="text-muted">Coming soon</p>
      </Section>
      <Section title="Notifications">
        <p className="text-muted">Coming soon</p>
      </Section>

      <form action={logout}>
        <button type="submit" className="min-h-12 w-full rounded-xl bg-surface font-semibold text-danger">
          Sign out
        </button>
      </form>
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
    <div className="flex items-center justify-between gap-3">
      <span id={id} className="font-medium">{props.label}</span>
      <div className="flex items-center gap-3">
        <input
          type="time"
          aria-label={`${props.label} time`}
          value={props.time}
          onChange={(e) => e.target.value && props.onTime(e.target.value)}
          className={field}
        />
        <button
          type="button"
          role="switch"
          aria-checked={props.on}
          aria-labelledby={id}
          onClick={() => props.onToggle(!props.on)}
          className="flex size-11 items-center justify-center"
        >
          <span className={`flex h-8 w-14 items-center rounded-full p-1 transition-colors ${props.on ? "bg-accent" : "bg-separator"}`}>
            <span className={`size-6 rounded-full bg-white shadow transition-transform ${props.on ? "translate-x-6" : ""}`} />
          </span>
        </button>
      </div>
    </div>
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
      else toast(result.error);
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
    else toast(result.error);
  }

  async function remove() {
    if (!removing) return;
    const key = removing;
    setRemoving(null);
    const result = await removePasskey(key.id);
    if (!result.ok) toast(result.error);
  }

  return (
    <Section title="Passkeys">
      {passkeys.length === 0 && <p className="text-muted">No passkeys yet.</p>}
      <ul>
        {passkeys.map((key) => (
          <li key={key.id} className="flex items-center gap-2 border-b border-separator py-2 last:border-b-0">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{key.name}</span>
              <span className="block text-sm text-muted">{addedLabel(key.createdAt)}</span>
            </span>
            <button
              type="button"
              aria-label={`Rename ${key.name}`}
              onClick={() => { setName(key.name); setRenaming(key); }}
              className="min-h-11 rounded-lg px-3 text-accent"
            >
              Rename
            </button>
            <button
              type="button"
              aria-label={`Remove ${key.name}`}
              onClick={() => setRemoving(key)}
              className="min-h-11 rounded-lg px-3 text-danger"
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => { setName("iPhone"); setAdding(true); }}
        className="min-h-12 w-full rounded-xl bg-background font-medium text-accent"
      >
        Add a passkey
      </button>

      <Sheet open={adding} onClose={() => setAdding(false)} title="Add a passkey">
        <form onSubmit={add} className="space-y-4">
          <div>
            <label htmlFor="passkey-name" className="mb-1 block text-sm text-muted">Passkey name</label>
            <input id="passkey-name" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} className={`${field} w-full`} />
          </div>
          <button type="submit" disabled={busy} className="min-h-12 w-full rounded-xl bg-accent font-semibold text-white disabled:opacity-50">
            Continue
          </button>
        </form>
      </Sheet>

      <Sheet open={renaming !== null} onClose={() => setRenaming(null)} title="Rename passkey">
        <form onSubmit={rename} className="space-y-4">
          <div>
            <label htmlFor="passkey-rename" className="mb-1 block text-sm text-muted">Passkey name</label>
            <input id="passkey-rename" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} className={`${field} w-full`} />
          </div>
          <button type="submit" className="min-h-12 w-full rounded-xl bg-accent font-semibold text-white">Save</button>
        </form>
      </Sheet>

      <ConfirmDialog
        open={removing !== null}
        title="Remove passkey"
        message={removing ? `Remove ${removing.name}? You won't be able to sign in with it any more.` : ""}
        confirmLabel="Remove"
        onConfirm={remove}
        onCancel={() => setRemoving(null)}
      />
    </Section>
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
      toast(result.error);
    }
  }

  const input = (id: string, label: string, value: string, set: (v: string) => void, autoComplete: string) => (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm text-muted">{label}</label>
      <input id={id} type="password" required autoComplete={autoComplete} value={value} onChange={(e) => set(e.target.value)} className={`${field} w-full`} />
    </div>
  );

  return (
    <Section title="Password">
      <form onSubmit={submit} className="space-y-3">
        {input("password-current", "Current", currentPassword, setCurrentPassword, "current-password")}
        {input("password-new", "New", next, setNext, "new-password")}
        {input("password-confirm", "Repeat new", confirm, setConfirm, "new-password")}
        <button type="submit" disabled={busy} className="min-h-12 w-full rounded-xl bg-accent font-semibold text-white disabled:opacity-50">
          Change password
        </button>
      </form>
    </Section>
  );
}
