"use client";

import { useState } from "react";
import { Button } from "@/components/Button";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { Field } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { TonePicker } from "@/components/TonePicker";
import { CLASS_KINDS, KIND_LABELS, TONES, WEEKDAYS, formatWeeks, parseWeeks, type ClassKind, type Tone, type WeekRule, type Weekday } from "@/lib/classes";
import { capitalise, dayMonth, longDate } from "@/lib/dates";
import { weekdayIndex } from "@/lib/day";
import { cancelClass, createClass, editClass, removeClass } from "@/server/actions/classes";
import type { ClassEditScope, ClassItem, ClassOnDay, ClassPatch } from "@/server/services/classes";

const FORM_ID = "class-form";

/** What the form holds: empty strings stand for "not set". */
type Draft = {
  title: string;
  moduleCode: string;
  kind: ClassKind;
  lecturer: string;
  weekday: Weekday;
  start: string;
  end: string;
  room: string;
  weekRule: WeekRule;
  weeks: string;
  weekOne: string;
  validFrom: string;
  validUntil: string;
  colour: Tone;
};

/** The fields one week can differ in. */
const WEEK_FIELDS: (keyof Draft)[] = ["weekday", "start", "end", "room"];

const WEEK_OPTIONS: { value: WeekRule; label: string }[] = [
  { value: "all", label: "Every" },
  { value: "odd", label: "Odd" },
  { value: "even", label: "Even" },
  { value: "custom", label: "Set" },
];

const weekdayOf = (date: string) => WEEKDAYS[weekdayIndex(date)];

function newDraft(today: string, like?: ClassItem): Draft {
  return {
    title: "",
    moduleCode: "",
    kind: "lecture",
    lecturer: "",
    weekday: weekdayOf(today),
    start: "09:00",
    end: "10:00",
    room: "",
    weekRule: "all",
    weeks: "",
    // The rest of the timetable says when the term is.
    weekOne: like?.weekOne ?? today,
    validFrom: like?.validFrom ?? today,
    validUntil: like?.validUntil ?? "",
    colour: TONES[0],
  };
}

/** The class as it is this week: a moved one shows where it has moved to. */
function draftOf(item: ClassItem, one: ClassOnDay): Draft {
  return {
    title: item.title,
    moduleCode: item.moduleCode,
    kind: item.kind,
    lecturer: item.lecturer,
    weekday: weekdayOf(one.date),
    start: one.start,
    end: one.end,
    room: one.room,
    weekRule: item.weekRule,
    weeks: formatWeeks(item.weeks),
    weekOne: item.weekOne,
    validFrom: item.validFrom,
    validUntil: item.validUntil ?? "",
    colour: item.colour,
  };
}

/** The values to save, or what's wrong with the weeks. */
function readDraft({ weeks, weekRule, validUntil, ...rest }: Draft) {
  const numbers = weekRule === "custom" ? parseWeeks(weeks) : [];
  if (numbers === null) return { error: "Use week numbers such as 1-6, 8-13." };
  return { values: { ...rest, weekRule, weeks: numbers, validUntil: validUntil || null } };
}

function changedFields(from: Draft, to: Draft): (keyof Draft)[] {
  return (Object.keys(to) as (keyof Draft)[]).filter((key) => from[key] !== to[key] && (key !== "weeks" || to.weekRule === "custom"));
}

type FieldsProps = { draft: Draft; onChange: (change: Partial<Draft>) => void; isNew: boolean; weeksError?: string; onColour: (colour: Tone) => void };

function ClassFields({ draft, onChange, isNew, weeksError, onColour }: FieldsProps) {
  return (
    <>
      <div className="grid grid-cols-[1fr_7.5rem] gap-2.5">
        <Field id="class-title" label="Title" strong data-autofocus={isNew || undefined} required maxLength={100} placeholder="Databases" value={draft.title} onChange={(e) => onChange({ title: e.target.value })} />
        <Field id="class-code" label="Module" maxLength={20} placeholder="CMPU2007" autoCapitalize="characters" autoComplete="off" value={draft.moduleCode} onChange={(e) => onChange({ moduleCode: e.target.value })} />
      </div>
      <SegmentedControl name="class-kind" legend="Type" options={CLASS_KINDS.map((value) => ({ value, label: KIND_LABELS[value] }))} value={draft.kind} onChange={(kind) => onChange({ kind })} />
      <div className="grid grid-cols-2 gap-2.5">
        <Field as="select" id="class-day" label="Day" value={draft.weekday} onChange={(e) => onChange({ weekday: e.target.value as Weekday })}>
          {WEEKDAYS.map((day) => (
            <option key={day} value={day}>{capitalise(day)}</option>
          ))}
        </Field>
        <Field id="class-room" label="Room" maxLength={60} autoComplete="off" value={draft.room} onChange={(e) => onChange({ room: e.target.value })} />
        <Field id="class-start" label="Starts" type="time" figure required value={draft.start} onChange={(e) => onChange({ start: e.target.value })} />
        <Field id="class-end" label="Ends" type="time" figure required value={draft.end} onChange={(e) => onChange({ end: e.target.value })} />
      </div>
      <Field id="class-lecturer" label="Lecturer" maxLength={80} autoComplete="off" autoCapitalize="words" value={draft.lecturer} onChange={(e) => onChange({ lecturer: e.target.value })} />
      <SegmentedControl name="class-weeks" legend="Weeks" options={WEEK_OPTIONS} value={draft.weekRule} onChange={(weekRule) => onChange({ weekRule })} />
      {draft.weekRule !== "all" && (
        <div className="fade-in grid grid-cols-2 items-start gap-2.5">
          {draft.weekRule === "custom" && (
            <Field id="class-week-numbers" label="Week numbers" figure required placeholder="1-6, 8-13" autoComplete="off" value={draft.weeks} error={weeksError} onChange={(e) => onChange({ weeks: e.target.value })} />
          )}
          <Field id="class-week-one" label="A day in week 1" type="date" figure required value={draft.weekOne} onChange={(e) => onChange({ weekOne: e.target.value })} />
        </div>
      )}
      <div className="grid grid-cols-2 gap-2.5">
        {isNew && <Field id="class-from" label="First day" type="date" figure required value={draft.validFrom} onChange={(e) => onChange({ validFrom: e.target.value })} />}
        <Field id="class-until" label="Last day" type="date" figure value={draft.validUntil} onChange={(e) => onChange({ validUntil: e.target.value })} />
      </div>
      <TonePicker name="class-colour" value={draft.colour} onChange={onColour} />
    </>
  );
}

function NewClassForm({ today, like, onDone }: { today: string; like?: ClassItem; onDone: () => void }) {
  const toast = useToast();
  const [draft, setDraft] = useState(() => newDraft(today, like));
  // Until one is picked the class takes the colour its module already has.
  const [picked, setPicked] = useState(false);
  const [weeksError, setWeeksError] = useState<string>();
  const [saving, setSaving] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    const read = readDraft(draft);
    setWeeksError(read.error);
    if (!read.values) return;
    setSaving(true);
    const { colour, ...values } = read.values;
    const result = await createClass(picked ? { ...values, colour } : values);
    setSaving(false);
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast(`${draft.title.trim()} added`);
    onDone();
  }

  return (
    <form id={FORM_ID} onSubmit={submit} className="space-y-3.5 desk:space-y-4">
      <ClassFields
        isNew
        draft={draft}
        onChange={(change) => setDraft((d) => ({ ...d, ...change }))}
        weeksError={weeksError}
        onColour={(colour) => {
          setPicked(true);
          setDraft((d) => ({ ...d, colour }));
        }}
      />
      {!picked && <p className="text-small text-ink-2">Classes of one module share a colour unless you pick another.</p>}
    </form>
  );
}

function EditClassForm({ item, one, onDone }: { item: ClassItem; one: ClassOnDay; onDone: () => void }) {
  const toast = useToast();
  const [original] = useState(() => draftOf(item, one));
  const [draft, setDraft] = useState(original);
  const [weeksError, setWeeksError] = useState<string>();
  const [saving, setSaving] = useState(false);
  /** Changes waiting for an answer about the weeks after this one. */
  const [asking, setAsking] = useState<ClassPatch | null>(null);
  const [removing, setRemoving] = useState(false);
  const { plannedDate } = one;
  const cancelled = one.status === "cancelled";

  async function run(action: () => ReturnType<typeof editClass>, done: string, undo?: () => void) {
    setAsking(null);
    setRemoving(false);
    setSaving(true);
    const result = await action();
    setSaving(false);
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast(done, undo && { action: { label: "Undo", onClick: undo } });
    onDone();
  }

  const save = (patch: ClassPatch, scope: ClassEditScope) =>
    run(() => editClass(item.id, scope, plannedDate, patch), scope === "this_week" ? `${item.title} changed for this week` : `${item.title} changed from ${dayMonth(plannedDate)} on`);

  const setCancelled = (value: boolean) =>
    run(
      () => cancelClass(item.id, plannedDate, value),
      value ? `${item.title} cancelled on ${dayMonth(plannedDate)}` : `${item.title} is back on ${dayMonth(plannedDate)}`,
      value
        ? async () => {
            const result = await cancelClass(item.id, plannedDate, false);
            if (!result.ok) toast(result.error, { tone: "error" });
          }
        : undefined,
    );

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    const changed = changedFields(original, draft);
    if (changed.length === 0) return onDone();
    const read = readDraft(draft);
    setWeeksError(read.error);
    if (!read.values) return;
    const { values } = read;
    const keys = changed.includes("weekRule") ? [...changed, "weeks" as const] : changed;
    const patch = Object.fromEntries(keys.map((key) => [key, values[key]])) as ClassPatch;
    // One week can only differ in day, times and room; anything else is about the class itself.
    if (changed.every((key) => WEEK_FIELDS.includes(key))) setAsking(patch);
    else if (changed.length === 1 && changed[0] === "colour") void run(() => editClass(item.id, "from_date", plannedDate, patch), `${item.title} has a new colour`);
    else void save(patch, "from_date");
  }

  return (
    <form id={FORM_ID} onSubmit={submit} className="space-y-3.5 desk:space-y-4">
      <p className="text-small text-ink-2">
        {longDate(one.date)}, week <span className="mono">{one.week}</span>
        {cancelled && " · cancelled"}
        {one.status === "moved" && ` · changed for this week, usually ${capitalise(item.weekday)} ${item.start}${item.room ? ` in ${item.room}` : ""}`}
        {item.linked && ". Follows your timetable link, and keeps what you change here"}
      </p>
      <ClassFields isNew={false} draft={draft} onChange={(change) => setDraft((d) => ({ ...d, ...change }))} weeksError={weeksError} onColour={(colour) => setDraft((d) => ({ ...d, colour }))} />
      <div className="flex gap-2 pt-1">
        <Button variant="danger" disabled={saving} onClick={() => setRemoving(true)} className="flex-1">
          Remove class
        </Button>
        <Button variant="quiet" disabled={saving} onClick={() => setCancelled(!cancelled)} className="flex-1">
          {cancelled ? "Put it back" : "Cancel this week"}
        </Button>
      </div>
      <ConfirmSheet
        open={asking !== null}
        tone="choice"
        title={`Change ${item.title}`}
        message={`Only the class of ${longDate(plannedDate)}, or also every one after it? Earlier weeks stay as they were.`}
        confirmLabel="This week only"
        onConfirm={() => asking && void save(asking, "this_week")}
        alternative={{ label: "From now on", onClick: () => asking && void save(asking, "from_date") }}
        onCancel={() => setAsking(null)}
      />
      <ConfirmSheet
        open={removing}
        title={`Remove ${item.title}?`}
        message={`It's off the timetable from ${longDate(plannedDate)} on. Earlier weeks stay.`}
        confirmLabel="Remove class"
        onConfirm={() => void run(() => removeClass(item.id, plannedDate), `${item.title} removed from ${dayMonth(plannedDate)} on`)}
        onCancel={() => setRemoving(false)}
      />
    </form>
  );
}

export function NewClassSheet({ open, onClose, today, like }: { open: boolean; onClose: () => void; today: string; like?: ClassItem }) {
  return (
    <Sheet open={open} onClose={onClose} title="New class" detent="large" primaryAction={{ label: "Add", desktopLabel: "Add class", form: FORM_ID }}>
      <NewClassForm today={today} like={like} onDone={onClose} />
    </Sheet>
  );
}

/** Opens for a class on one day, from the timetable or from Today. */
export function EditClassSheet({ one, series, onClose }: { one: ClassOnDay | null; series: ClassItem[]; onClose: () => void }) {
  const item = one && series.find((entry) => entry.id === one.classId);
  return (
    <Sheet open={Boolean(item)} onClose={onClose} title="Edit class" detent="large" primaryAction={{ label: "Save", form: FORM_ID }}>
      {one && item && <EditClassForm key={`${one.classId} ${one.plannedDate}`} item={item} one={one} onDone={onClose} />}
    </Sheet>
  );
}
