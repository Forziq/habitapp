"use client";

import { ArrowUpDown, Pencil, Plus } from "lucide-react";
import { startTransition, useOptimistic, useState } from "react";
import { Button } from "@/components/Button";
import { Chip } from "@/components/Chip";
import { Field, FieldError } from "@/components/Field";
import { ListRow } from "@/components/ListGroup";
import { Sheet } from "@/components/Sheet";
import { SortableGroup } from "@/components/SortableGroup";
import { useToast } from "@/components/Toast";
import { TonePicker, ToneSquare } from "@/components/TonePicker";
import { TONE_CHOICES, type Tone } from "@/lib/classes";
import { createIdeaCategory, deleteIdeaCategory, reorderIdeaCategories, restoreIdeaCategory, updateIdeaCategory } from "@/server/actions/brain";
import type { CategoryView } from "@/server/services/idea-categories";

/** The first colour no other category has. */
const freeTone = (used: CategoryView[]): Tone => TONE_CHOICES.find((tone) => !used.some((one) => one.tone === tone)) ?? TONE_CHOICES[used.length % TONE_CHOICES.length];

/** Name and colour of one category, new or not. It isn't a form element: it can stand inside another form. */
export function CategoryFields({ category, all, onDone, onCancel }: { category?: CategoryView; all: CategoryView[]; onDone: (saved: CategoryView) => void; onCancel: () => void }) {
  const [name, setName] = useState(category?.name ?? "");
  const [tone, setTone] = useState<Tone>(category?.tone ?? freeTone(all));
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  async function save() {
    if (saving) return;
    setSaving(true);
    const result = category ? await updateIdeaCategory(category.id, { name, tone }) : await createIdeaCategory({ name, tone });
    setSaving(false);
    if (!result.ok) return setError(result.error);
    onDone("data" in result ? (result.data as CategoryView) : { ...category!, name: name.trim(), tone });
  }

  return (
    <div
      role="group"
      aria-label={category ? `Edit ${category.name}` : "New category"}
      className="row flex flex-col gap-4 rounded-row p-4"
      onKeyDown={(event) => {
        if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return;
        event.preventDefault();
        void save();
      }}
    >
      {error && <FieldError>{error}</FieldError>}
      <Field id={`category-name-${category?.id ?? "new"}`} label="Name" strong maxLength={40} autoComplete="off" placeholder="Apps" value={name} onChange={(event) => setName(event.target.value)} />
      <TonePicker name={`category-tone-${category?.id ?? "new"}`} value={tone} onChange={setTone} />
      <div className="flex gap-2.5">
        <Button variant="quiet" onClick={() => void save()} working={saving}>{saving ? "Saving…" : category ? "Save" : "Add it"}</Button>
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}

/** Add, rename, colour, move and delete categories. Their ideas always stay. */
export function CategorySheet({ open, onClose, categories, adding: startAdding = false }: { open: boolean; onClose: () => void; categories: CategoryView[]; adding?: boolean }) {
  const toast = useToast();
  const [editing, setEditing] = useState<number | "new" | null>(startAdding ? "new" : null);
  const [reordering, setReordering] = useState(false);
  const [ordered, setOrder] = useOptimistic(categories, (state, ids: number[]) => ids.map((id) => state.find((one) => one.id === id)!));
  const current = categories.find((one) => one.id === editing);

  function reorder(ids: number[]) {
    startTransition(async () => {
      setOrder(ids);
      const result = await reorderIdeaCategories(ids);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  async function remove({ id, name }: CategoryView) {
    setEditing(null);
    const result = await deleteIdeaCategory(id);
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast(`${name} deleted. Its ideas stay`, {
      action: {
        label: "Undo",
        onClick: async () => {
          const back = await restoreIdeaCategory(id);
          if (!back.ok) toast(back.error, { tone: "error" });
        },
      },
    });
  }

  return (
    <Sheet open={open} onClose={onClose} title="Edit categories" primaryAction={{ label: "Done", onClick: onClose }}>
      <div className="flex flex-col gap-4">
        {current ? (
          <>
            <CategoryFields key={current.id} category={current} all={categories} onDone={() => setEditing(null)} onCancel={() => setEditing(null)} />
            <Button variant="ghost" onClick={() => void remove(current)} className="self-start text-danger!">Delete {current.name}</Button>
          </>
        ) : (
          <>
            {categories.length > 0 && (
              <SortableGroup
                label="Categories"
                items={ordered}
                reordering={reordering}
                nameOf={(one) => one.name}
                onReorder={reorder}
                renderRow={(one, controls) => (
                  <ListRow as="div" leading={<ToneSquare tone={one.tone} className="size-3.5" />} title={one.name} onClick={reordering ? undefined : () => setEditing(one.id)} trailing={reordering ? controls : <Pencil aria-hidden strokeWidth={1.8} className="size-4.5 text-ink-3" />} />
                )}
              />
            )}
            {editing === "new" ? (
              <CategoryFields all={categories} onDone={() => setEditing(null)} onCancel={() => setEditing(null)} />
            ) : (
              <div className="flex flex-wrap gap-2.5">
                <Button variant="quiet" onClick={() => setEditing("new")}><Plus aria-hidden strokeWidth={2} className="size-4.5" />New category</Button>
                {categories.length > 1 && <Button variant="ghost" aria-pressed={reordering} onClick={() => setReordering(!reordering)}><ArrowUpDown aria-hidden strokeWidth={1.8} className="size-4.5" />{reordering ? "Done moving" : "Reorder"}</Button>}
              </div>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}

/** Which category an idea is in: one, or none. A new one can be made on the spot. */
export function CategoryChoice({ categories, value, onChange }: { categories: CategoryView[]; value: number | null; onChange: (id: number | null) => void }) {
  const [making, setMaking] = useState(false);
  // One just made is here before the page has it.
  const [made, setMade] = useState<CategoryView[]>([]);
  const all = [...categories, ...made.filter((one) => !categories.some(({ id }) => id === one.id))];
  if (making) {
    return (
      <CategoryFields
        all={all}
        onCancel={() => setMaking(false)}
        onDone={(category) => {
          setMade([...made, category]);
          onChange(category.id);
          setMaking(false);
        }}
      />
    );
  }
  return (
    <div role="group" aria-label="Category" className="flex flex-col gap-2">
      <p aria-hidden className="text-field-label">Category</p>
      <div className="flex flex-wrap gap-2">
        {all.length > 0 && <Chip selected={value === null} onClick={() => onChange(null)}>None</Chip>}
        {all.map((one) => <Chip key={one.id} selected={value === one.id} onClick={() => onChange(one.id)}><ToneSquare tone={one.tone} />{one.name}</Chip>)}
        <Button variant="ghost" size="small" onClick={() => setMaking(true)}><Plus aria-hidden strokeWidth={2} className="size-4.5" />New category</Button>
      </div>
    </div>
  );
}
