"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Chip } from "@/components/Chip";
import { Field, FieldError } from "@/components/Field";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { DESCRIPTION_MAX, FACT_MAX, GROUP_MAX, NAME_MAX, PERSON_NOTES_MAX, personHref } from "@/lib/people";
import { addPerson, updatePerson } from "@/server/actions/people";
import type { PeopleGroup, PersonView } from "@/server/services/people";

const FORM_ID = "person-form";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

type Props = { open: boolean; onClose: () => void; groups: PeopleGroup[] } & ({ person: PersonView; group?: never } | { person?: never; /** The group a new person starts in. */ group: string | null });

/** A new person, or who someone is. Only the name is needed. */
export function PersonSheet({ open, onClose, groups, person, group: first }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [name, setName] = useState(person?.name ?? "");
  const [group, setGroup] = useState(person?.group ?? first ?? null);
  const [newGroup, setNewGroup] = useState<string | null>(null);
  const [description, setDescription] = useState(person?.description ?? "");
  const [facts, setFacts] = useState("");
  const [notes, setNotes] = useState(person?.notes ?? "");
  const [year, setYear] = useState(person?.birthday?.length === 10 ? person.birthday.slice(0, 4) : "");
  const [month, setMonth] = useState(person?.birthday?.slice(-5, -3) ?? "");
  const [day, setDay] = useState(person?.birthday ? String(Number(person.birthday.slice(-2))) : "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(undefined);
    // What is only half filled in goes along as it is, so it's said to be wrong rather than dropped.
    const birthday = day || month || year ? `${year ? `${year}-` : ""}${month || "00"}-${day.padStart(2, "0")}` : null;
    const details = { name, group: newGroup === null ? group : newGroup.trim() || null, description, birthday };
    try {
      const added = person ? null : await addPerson({ ...details, facts: facts.split("\n").filter((line) => line.trim()) });
      const result = added ?? (await updatePerson(person!.id, { ...details, notes }));
      if (!result.ok) return setError(result.error);
      pressField();
      onClose();
      if (!added?.ok) return;
      toast(`${name.trim()} added`);
      router.push(personHref(added.data));
    } catch {
      setError("Couldn’t reach the server. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title={person ? `Edit ${person.name}` : "Add someone"} detent="large" primaryAction={{ label: saving ? "Saving…" : person ? "Save" : "Add", form: FORM_ID, working: saving }}>
      <form id={FORM_ID} onSubmit={submit} className="flex flex-col gap-5">
        <Field id="person-name" label="Name" strong required maxLength={NAME_MAX} autoComplete="off" autoCapitalize="words" data-autofocus={!person || undefined} value={name} onChange={(event) => setName(event.target.value)} />
        <div role="group" aria-labelledby="person-group">
          <p id="person-group" className="text-field-label mb-1.5">Group</p>
          <div className="flex flex-wrap gap-2">
            {groups.map((one) => (
              <Chip key={one.id} selected={newGroup === null && group === one.name} onClick={() => { setNewGroup(null); setGroup(newGroup === null && group === one.name ? null : one.name); }}>{one.name}</Chip>
            ))}
            <Chip selected={newGroup !== null} onClick={() => setNewGroup(newGroup === null ? "" : null)}><Plus aria-hidden strokeWidth={2} className="size-4" />New group</Chip>
          </div>
          {newGroup !== null && <Field id="person-new-group" label="The new group’s name" autoFocus maxLength={GROUP_MAX} autoComplete="off" value={newGroup} onChange={(event) => setNewGroup(event.target.value)} className="mt-3" />}
        </div>
        <Field id="person-description" label="Who they are, in one line" maxLength={DESCRIPTION_MAX} autoComplete="off" placeholder="Optional" value={description} onChange={(event) => setDescription(event.target.value)} />
        {!person && <Field as="textarea" id="person-facts" label="Facts, one a line" rows={3} maxLength={FACT_MAX * 10} placeholder={"Trades gold\nAllergic to nuts"} value={facts} onChange={(event) => setFacts(event.target.value)} />}
        <fieldset>
          <legend className="sr-only">Birthday</legend>
          <div className="grid grid-cols-[4.5rem_minmax(0,1fr)_5.5rem] gap-2">
            <Field id="person-day" label="Birthday" figure inputMode="numeric" maxLength={2} autoComplete="off" placeholder="Day" value={day} onChange={(event) => setDay(event.target.value.replace(/\D/g, ""))} />
            <Field as="select" id="person-month" label="Month" value={month} onChange={(event) => setMonth(event.target.value)}>
              <option value="">Not set</option>
              {MONTHS.map((label, index) => <option key={label} value={String(index + 1).padStart(2, "0")}>{label}</option>)}
            </Field>
            <Field id="person-year" label="Year" figure inputMode="numeric" maxLength={4} autoComplete="off" placeholder="If known" value={year} onChange={(event) => setYear(event.target.value.replace(/\D/g, ""))} />
          </div>
          <p className="text-small mt-1.5 text-ink-2">Today shows it three days before.</p>
        </fieldset>
        {person && <Field as="textarea" id="person-notes" label="Notes" rows={5} maxLength={PERSON_NOTES_MAX} value={notes} onChange={(event) => setNotes(event.target.value)} />}
        {error && <FieldError>{error}</FieldError>}
      </form>
    </Sheet>
  );
}
