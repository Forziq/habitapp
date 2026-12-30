"use client";

import { Pencil, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useState, type FormEvent } from "react";
import { Field, FieldError } from "@/components/Field";
import { Menu } from "@/components/Menu";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { useOpenKey } from "@/components/useSheetDialog";
import { TAKE_MAX } from "@/lib/media";
import { PHASE_LABELS, PHASES, type Phase } from "@/lib/perfumes";
import { deletePerfume, restorePerfume, updatePerfume } from "@/server/actions/perfumes";
import type { PerfumePatch, PerfumeView } from "@/server/services/perfumes";

const FORM_ID = "perfume-form";

export type Original = { id: number; label: string };

/** What is rare: changing the details by hand, and deleting it. */
export function PerfumeMenu({ perfume, originals }: { perfume: PerfumeView; originals: Original[] }) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const editKey = useOpenKey(editing);
  const { id, title } = perfume;

  function remove() {
    startTransition(async () => {
      const result = await deletePerfume(id);
      if (!result.ok) return toast(result.error, { tone: "error" });
      router.push("/brain/media?kind=perfume");
      toast(`${title} deleted`, { action: { label: "Undo", onClick: () => void restorePerfume(id).then((undone) => !undone.ok && toast(undone.error, { tone: "error" })) } });
    });
  }

  return (
    <>
      <Menu label="More actions" items={[{ label: "Edit", icon: Pencil, onSelect: () => setEditing(true) }, { label: "Delete", icon: Trash2, tone: "danger", onSelect: remove }]} />
      <EditSheet key={editKey} open={editing} perfume={perfume} originals={originals} onClose={() => setEditing(false)} />
    </>
  );
}

const listed = (text: string) => text.split(",").map((name) => name.trim()).filter(Boolean);

function EditSheet({ open, perfume, originals, onClose }: { open: boolean; perfume: PerfumeView; originals: Original[]; onClose: () => void }) {
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const written = (phase: Phase) => perfume.notes[phase].map((note) => note.name).join(", ");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();
    const year = text("year");
    // Only what he changed is sent: that is what becomes his.
    const patch: PerfumePatch = {};
    for (const field of ["name", "house", "strength", "take"] as const) if (text(field) !== perfume[field]) patch[field] = text(field);
    if (year !== String(perfume.year ?? "")) patch.year = year === "" ? null : Number(year);
    if (perfume.vault && text("number") !== (perfume.number ?? "")) patch.number = text("number") || null;
    if (perfume.vault && text("original") !== String(perfume.originalId ?? "")) patch.originalId = Number(text("original")) || null;
    for (const phase of PHASES) if (text(phase) !== written(phase)) patch[phase] = listed(text(phase));
    if (Object.keys(patch).length === 0) return onClose();
    setSaving(true);
    const result = await updatePerfume(perfume.id, patch).catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Try again." }));
    setSaving(false);
    if (!result.ok) return setError(result.error);
    pressField();
    onClose();
  }

  return (
    <Sheet open={open} onClose={onClose} title="Edit perfume" detent="large" primaryAction={{ label: saving ? "Saving…" : "Save", form: FORM_ID, working: saving }}>
      <form id={FORM_ID} onSubmit={submit} className="flex flex-col gap-4">
        <Field id="perfume-take" name="take" label="Your line about it" maxLength={TAKE_MAX} autoComplete="off" placeholder="Optional" defaultValue={perfume.take} />
        <Field id="perfume-name" name="name" label="Name" strong required maxLength={120} autoComplete="off" defaultValue={perfume.name} />
        <Field id="perfume-house" name="house" label="House" maxLength={80} autoComplete="off" defaultValue={perfume.house} />
        <div className="grid grid-cols-[1fr_7rem] gap-3">
          <Field id="perfume-strength" name="strength" label="Strength" maxLength={40} autoComplete="off" placeholder="Eau de parfum" defaultValue={perfume.strength} />
          <Field id="perfume-year" name="year" label="Came out" type="number" inputMode="numeric" min={1700} max={2200} figure autoComplete="off" defaultValue={perfume.year ?? ""} />
        </div>
        {perfume.vault && <Field id="perfume-number" name="number" label="Essence Vault’s number" inputMode="numeric" pattern="\d{1,4}" maxLength={4} figure autoComplete="off" defaultValue={perfume.number ?? ""} />}
        {perfume.vault && (
          <Field as="select" id="perfume-original" name="original" label="Inspired by" defaultValue={perfume.originalId ?? ""}>
            <option value="">Not on your shelves</option>
            {originals.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </Field>
        )}
        {PHASES.map((phase) => <Field key={phase} id={`perfume-${phase}`} name={phase} label={`${PHASE_LABELS[phase].name} notes`} autoComplete="off" placeholder="Bergamot, Lavender" defaultValue={written(phase)} />)}
        {error && <FieldError>{error}</FieldError>}
      </form>
    </Sheet>
  );
}
