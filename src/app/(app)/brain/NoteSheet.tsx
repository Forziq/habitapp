"use client";

import { Lightbulb } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/Button";
import { Field, FieldError } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { useOpenKey } from "@/components/useSheetDialog";
import { BRAIN_KINDS, BRAIN_NOTE_MAX, BRAIN_TEXT_MAX, BRAIN_WORDS, brainHref, splitNote, type BrainKind, type BrainSource } from "@/lib/brain";
import { addBrainItem, updateBrainItem } from "@/server/actions/brain";
import type { CategoryView } from "@/server/services/idea-categories";
import { CategoryChoice } from "./CategorySheet";

type Words = { text: string; note: string };
type Props = { open: boolean; onClose: () => void; kind: BrainKind; /** Where ideas can go. Left out: it isn't asked. */ categories?: CategoryView[]; /** What a new idea starts in. */ categoryId?: number | null } & (
  | { item: Words & { id: number; category?: CategoryView | null }; source?: never; words?: never; intro?: never }
  | { item?: never; /** Where it comes from. */ source?: BrainSource; words?: Words; intro?: ReactNode }
);

/** Adds an idea, a lesson or a memory, or changes one: the sentence, and a note under it when there is more to say. */
export function NoteSheet({ open, onClose, kind: first, item, source, words, intro, categories, categoryId: startsIn = null }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [kind, setKind] = useState(first);
  const [text, setText] = useState(item?.text ?? words?.text ?? "");
  const [note, setNote] = useState(item?.note ?? words?.note ?? "");
  const [categoryId, setCategoryId] = useState(item ? (item.category?.id ?? null) : startsIn);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const { add, ask, one } = BRAIN_WORDS[kind];
  // Two sheets can be on one page, e.g. a list and what is open beside it.
  const form = `note-${item ? item.id : "new"}`;

  async function submit(event: FormEvent) {
    event.preventDefault();
    // React passes it on to a form this sheet was opened from.
    event.stopPropagation();
    if (saving) return;
    setSaving(true);
    setError(undefined);
    const inCategory = categories && kind === "idea" ? { categoryId } : {};
    try {
      const added = item ? null : await addBrainItem({ kind, text, note, source, ...inCategory });
      const result = added ?? (await updateBrainItem(item!.id, { kind, text, note, ...inCategory }));
      if (!result.ok) return setError(result.error);
      pressField();
      onClose();
      if (!added?.ok) return void (kind !== first && router.replace(brainHref({ id: item!.id, kind })));
      const href = `${brainHref({ id: added.data, kind })}${source ? "" : window.location.search}`;
      // Made from something else, he stays where he is.
      if (source) toast(`${one} kept`, { action: { label: "Open", onClick: () => router.push(href) } });
      else router.push(href);
    } catch {
      setError("Couldn’t reach the server. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title={item ? `Edit ${one.toLowerCase()}` : add} intro={intro} detent="large" primaryAction={{ label: saving ? "Saving…" : item ? "Save" : "Keep it", form, working: saving }}>
      <form id={form} onSubmit={submit} className="flex flex-col gap-5">
        <SegmentedControl name={`${form}-kind`} legend="Kind" hideLegend options={BRAIN_KINDS.map((value) => ({ value, label: BRAIN_WORDS[value].one }))} value={kind} onChange={setKind} />
        <Field as="textarea" id={`${form}-text`} label={ask} rows={2} required maxLength={BRAIN_TEXT_MAX} data-autofocus={!item || undefined} value={text} onChange={(event) => setText(event.target.value)} className="[&_textarea]:field-sizing-content [&_textarea]:font-medium" />
        <Field as="textarea" id={`${form}-more`} label="Note" rows={4} maxLength={BRAIN_NOTE_MAX} placeholder="Optional" value={note} onChange={(event) => setNote(event.target.value)} />
        {categories && kind === "idea" && <CategoryChoice categories={categories} value={categoryId} onChange={setCategoryId} />}
        {error && <FieldError>{error}</FieldError>}
      </form>
    </Sheet>
  );
}

/** "Make this a lesson" beside something he wrote. It opens the sheet with his words in it, so he can turn them into a rule. */
export function MakeLesson({ words, source, className }: { words: string; source: BrainSource; className?: string }) {
  const [open, setOpen] = useState(false);
  const key = useOpenKey(open);
  return (
    <>
      <Button variant="ghost" size="small" onClick={() => setOpen(true)} className={className}>
        <Lightbulb aria-hidden strokeWidth={1.8} className="size-4" />
        Make this a lesson
      </Button>
      <NoteSheet key={key} open={open} onClose={() => setOpen(false)} kind="lesson" words={splitNote(words)} source={source} intro="Say it as the rule you’d give yourself next time." />
    </>
  );
}
