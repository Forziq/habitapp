"use client";

import { useState } from "react";
import { Button } from "@/components/Button";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { Field } from "@/components/Field";
import { ListRow } from "@/components/ListGroup";
import { ToneBar } from "@/components/ScheduleRow";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { TonePicker } from "@/components/TonePicker";
import { TONES, type Tone } from "@/lib/classes";
import { timeAgo } from "@/lib/dates";
import { connectCalendar, refreshCalendar, removeCalendar, updateCalendar } from "@/server/actions/calendars";
import type { CalendarItem } from "@/server/services/calendars";
import { ActionRow, Section } from "./ui";

const ADD_FORM = "add-calendar-form";
const EDIT_FORM = "edit-calendar-form";
const formClass = "space-y-3.5 desk:space-y-4";

function AddForm({ calendars, onBusy, onDone }: { calendars: CalendarItem[]; onBusy: (busy: boolean) => void; onDone: () => void }) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [colour, setColour] = useState<Tone>(() => [...TONES].reverse().find((tone) => !calendars.some((item) => item.colour === tone)) ?? TONES[0]);
  const [error, setError] = useState<string>();

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(undefined);
    onBusy(true);
    const result = await connectCalendar({ name, url, colour });
    onBusy(false);
    if (!result.ok) return setError(result.error);
    toast(`${name.trim()} added`);
    onDone();
  }

  return (
    <form id={ADD_FORM} onSubmit={submit} className={formClass}>
      <Field id="calendar-name" label="Name" strong data-autofocus required maxLength={40} placeholder="Family" value={name} onChange={(e) => setName(e.target.value)} />
      <Field
        id="calendar-url"
        label="Private iCal link"
        required
        inputMode="url"
        autoCapitalize="none"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        placeholder="https:// or webcal://"
        value={url}
        error={error}
        onChange={(e) => setUrl(e.target.value)}
      />
      <p className="text-small text-ink-2">Anyone with this link can read the calendar, so it&apos;s stored encrypted and not shown again.</p>
      <TonePicker name="calendar-colour" value={colour} onChange={setColour} />
    </form>
  );
}

function EditForm({ calendar, now, onDone }: { calendar: CalendarItem; now: number; onDone: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(calendar.name);
  const [colour, setColour] = useState(calendar.colour);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const result = await updateCalendar(calendar.id, { name, colour });
    if (result.ok) onDone();
    else toast(result.error, { tone: "error" });
  }

  async function refresh() {
    setBusy(true);
    const result = await refreshCalendar(calendar.id);
    setBusy(false);
    const error = result.ok ? result.data.error : result.error;
    toast(error ?? `${calendar.name} is up to date`, error ? { tone: "error" } : undefined);
  }

  async function remove() {
    setRemoving(false);
    const result = await removeCalendar(calendar.id);
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast(`${calendar.name} removed`);
    onDone();
  }

  return (
    <form id={EDIT_FORM} onSubmit={submit} className={formClass}>
      <Field id="calendar-edit-name" label="Name" strong required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
      <TonePicker name="calendar-edit-colour" value={colour} onChange={setColour} />
      <p className="text-small text-ink-2">
        {calendar.host && `From ${calendar.host}. `}
        {calendar.lastFetchedAt ? `Last updated ${timeAgo(calendar.lastFetchedAt, now)}.` : "Not fetched yet."}
        {calendar.error && <span className="mt-1 block text-danger">{calendar.error}</span>}
      </p>
      <div className="flex gap-2 pt-1">
        <Button variant="danger" onClick={() => setRemoving(true)} className="flex-1">Remove calendar</Button>
        <Button variant="quiet" disabled={busy} onClick={refresh} className="flex-1">Update now</Button>
      </div>
      <ConfirmSheet
        open={removing}
        title={`Remove ${calendar.name}?`}
        message="Its events leave this app and the link is forgotten. The calendar itself isn't touched."
        confirmLabel="Remove calendar"
        onConfirm={remove}
        onCancel={() => setRemoving(false)}
      />
    </form>
  );
}

/** Calendars from elsewhere, shown read-only on Today and in Upcoming. */
export function ConnectedCalendars({ calendars, now }: { calendars: CalendarItem[]; now: number }) {
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const editing = calendars.find((item) => item.id === editingId) ?? null;

  return (
    <>
      <Section title="Other calendars" note="Their events show on Today and in Upcoming, read-only, and update every half hour.">
        {calendars.map((calendar, index) => (
          <ListRow
            key={calendar.id}
            index={index}
            onClick={() => setEditingId(calendar.id)}
            disclosure
            leading={<ToneBar tone={calendar.colour} />}
            title={calendar.name}
            subtitle={
              calendar.error ? (
                <span className="text-danger">{calendar.error}</span>
              ) : (
                `${calendar.host} · ${calendar.lastFetchedAt ? `updated ${timeAgo(calendar.lastFetchedAt, now)}` : "not fetched yet"}`
              )
            }
          />
        ))}
        <ActionRow label="Add a calendar" onClick={() => setAdding(true)} />
      </Section>
      <Sheet
        open={adding}
        onClose={() => setAdding(false)}
        title="Add a calendar"
        primaryAction={{ label: busy ? "Reading…" : "Add", desktopLabel: busy ? "Reading…" : "Add calendar", form: ADD_FORM, disabled: busy }}
      >
        <AddForm calendars={calendars} onBusy={setBusy} onDone={() => setAdding(false)} />
      </Sheet>
      <Sheet open={editing !== null} onClose={() => setEditingId(null)} title="Edit calendar" primaryAction={{ label: "Save", form: EDIT_FORM }}>
        {editing && <EditForm key={editing.id} calendar={editing} now={now} onDone={() => setEditingId(null)} />}
      </Sheet>
    </>
  );
}
