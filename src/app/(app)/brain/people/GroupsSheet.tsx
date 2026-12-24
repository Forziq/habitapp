"use client";

import { Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/Button";
import { Field, FieldError } from "@/components/Field";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Sheet } from "@/components/Sheet";
import { GROUP_MAX } from "@/lib/people";
import { deleteGroup, saveGroup } from "@/server/actions/people";
import type { PeopleGroup } from "@/server/services/people";

const FORM_ID = "group-form";
type Draft = { id: number | null; name: string; aliases: string; count: number };

/** The groups and what else they are called, which is how a search for "uni" finds everyone from College. */
export function GroupsSheet({ open, onClose, groups }: { open: boolean; onClose: () => void; groups: PeopleGroup[] }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  function edit(next: Draft | null) {
    setError(undefined);
    setDraft(next);
  }

  async function run(change: () => ReturnType<typeof deleteGroup>) {
    if (saving) return;
    setSaving(true);
    const result = await change().catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Try again." }));
    setSaving(false);
    if (result.ok) edit(null);
    else setError(result.error);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (draft) void run(() => saveGroup(draft.id, { name: draft.name, aliases: draft.aliases.split(",") }));
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={draft ? (draft.id === null ? "New group" : "Edit group") : "Groups"}
      primaryAction={draft ? { label: saving ? "Saving…" : "Save", form: FORM_ID, working: saving } : undefined}
      secondaryAction={draft ? { label: "Back", onClick: () => edit(null) } : undefined}
    >
      {draft ? (
        <form id={FORM_ID} onSubmit={submit} className="flex flex-col gap-4">
          <Field id="group-name" label="Name" strong required maxLength={GROUP_MAX} autoComplete="off" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
          <div>
            <Field id="group-aliases" label="Also called" autoComplete="off" placeholder="uni, TU Dublin" value={draft.aliases} onChange={(event) => setDraft({ ...draft, aliases: event.target.value })} />
            <p className="text-small mt-1.5 text-ink-2">With commas between them. Search knows these names too.</p>
          </div>
          {error && <FieldError>{error}</FieldError>}
          {draft.id !== null && draft.count === 0 && (
            <Button variant="danger" disabled={saving} onClick={() => run(() => deleteGroup(draft.id!))} className="self-start"><Trash2 aria-hidden strokeWidth={1.8} className="size-4.5" />Delete group</Button>
          )}
        </form>
      ) : (
        <div className="flex flex-col gap-4">
          <ListGroup label="Groups">
            {groups.map(({ id, name, aliases, count }) => (
              <ListRow key={id} title={name} subtitle={aliases.length > 0 ? aliases.join(", ") : undefined} after={<span className="mono text-sm text-ink-2">{count}</span>} disclosure onClick={() => edit({ id, name, aliases: aliases.join(", "), count })} />
            ))}
          </ListGroup>
          <Button variant="quiet" onClick={() => edit({ id: null, name: "", aliases: "", count: 0 })}><Plus aria-hidden strokeWidth={2} className="size-4.5" />New group</Button>
        </div>
      )}
    </Sheet>
  );
}
