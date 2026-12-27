"use client";

import { ArrowUpDown, Plus } from "lucide-react";
import { startTransition, useOptimistic, useState } from "react";
import { Button } from "@/components/Button";
import { Field } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { Sheet } from "@/components/Sheet";
import { SortableGroup } from "@/components/SortableGroup";
import { TonePicker, ToneSquare } from "@/components/TonePicker";
import { useToast } from "@/components/Toast";
import { Toggle } from "@/components/Toggle";
import { TONE_CHOICES, type Tone } from "@/lib/classes";
import { formatMoney } from "@/lib/money";
import { archiveMoneyList, createMoneyList, reorderMoneyLists, updateMoneyList } from "@/server/actions/money";
import type { MoneyListItem, Sum } from "@/server/services/money";

const FORM_ID = "money-list-form";
type Row = MoneyListItem & { sums: Sum[] };

function thisMonth(sums: Sum[]): string {
  const parts = sums.flatMap(({ currency, expense, income }) => [expense > 0 && `${formatMoney(expense, currency)} spent`, income > 0 && `${formatMoney(income, currency)} in`]).filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : "Nothing this month";
}

/** Egor's lists, in the order the pickers show them. */
export function MoneyListsScreen({ lists }: { lists: Row[] }) {
  const toast = useToast();
  const [sheet, setSheet] = useState<{ list?: MoneyListItem } | null>(null);
  const [saving, setSaving] = useState(false);
  const [reordering, setReordering] = useState(false);
  const active = lists.filter((list) => !list.archived);
  const archived = lists.filter((list) => list.archived);
  const [ordered, setOrder] = useOptimistic(active, (state, ids: number[]) => ids.map((id) => state.find((list) => list.id === id)!));

  function reorder(ids: number[]) {
    startTransition(async () => {
      setOrder(ids);
      const result = await reorderMoneyLists(ids);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  async function archive(list: MoneyListItem, on: boolean) {
    setSheet(null);
    const result = await archiveMoneyList(list.id, on);
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast(on ? `${list.name} archived. Its entries still count` : `${list.name} is back`);
  }

  const plus = <Plus aria-hidden strokeWidth={1.8} className="size-5" />;
  const add = () => setSheet({});
  const order = active.length > 1 && (
    <Button variant="quiet" size="small" aria-pressed={reordering} onClick={() => setReordering(!reordering)}>
      <ArrowUpDown aria-hidden strokeWidth={1.8} className="size-4.5" />{reordering ? "Done" : "Reorder"}
    </Button>
  );

  return (
    <div className="flex flex-col gap-6 desk:max-w-180">
      <PageHeader
        title="Money lists"
        back={{ href: "/track/money", label: "Money" }}
        actions={<>{order}<IconButton label="New list" onClick={add} icon={plus} /></>}
        desktopActions={<>{order}<Button size="small" onClick={add}>{plus}New list</Button></>}
      />
      <SortableGroup
        label="Lists"
        items={ordered}
        reordering={reordering}
        nameOf={(list) => list.name}
        onReorder={reorder}
        renderRow={(list, controls) => (
          <ListRow
            as="div"
            leading={<ToneSquare tone={list.colour} className="size-3.5" />}
            title={list.name}
            subtitle={[list.countsAsProfit && "Counts as profit", thisMonth(list.sums)].filter(Boolean).join(" · ")}
            onClick={reordering ? undefined : () => setSheet({ list })}
            disclosure={!reordering}
            trailing={controls}
          />
        )}
      />
      {archived.length > 0 && (
        <Section label="Archived">
          <ListGroup label="Archived">
            {archived.map((list) => (
              <ListRow
                key={list.id}
                leading={<ToneSquare tone={list.colour} className="size-3.5" />}
                title={<span className="text-ink-2">{list.name}</span>}
                trailing={<Button variant="quiet" size="small" aria-label={`Restore ${list.name}`} onClick={() => void archive(list, false)}>Restore</Button>}
              />
            ))}
          </ListGroup>
        </Section>
      )}
      <Sheet
        open={sheet !== null}
        onClose={() => setSheet(null)}
        title={sheet?.list ? "Edit list" : "New list"}
        primaryAction={{ label: saving ? "Saving…" : "Save", form: FORM_ID, working: saving }}
        secondaryAction={sheet?.list && { label: "Archive", onClick: () => void archive(sheet.list!, true), disabled: saving }}
      >
        {sheet && <ListForm list={sheet.list} used={lists.map((list) => list.colour)} setSaving={setSaving} onDone={() => setSheet(null)} />}
      </Sheet>
    </div>
  );
}

function ListForm({ list, used, setSaving, onDone }: { list?: MoneyListItem; used: Tone[]; setSaving: (saving: boolean) => void; onDone: () => void }) {
  const [name, setName] = useState(list?.name ?? "");
  // A new list gets the first colour no other one has.
  const [colour, setColour] = useState<Tone>(list?.colour ?? TONE_CHOICES.find((tone) => !used.includes(tone)) ?? TONE_CHOICES[0]);
  const [countsAsProfit, setCounts] = useState(list?.countsAsProfit ?? false);
  const [error, setError] = useState<string>();

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    const result = list ? await updateMoneyList(list.id, { name, colour, countsAsProfit }) : await createMoneyList({ name, colour, countsAsProfit });
    setSaving(false);
    if (!result.ok) return setError(result.error);
    onDone();
  }

  return (
    <form id={FORM_ID} onSubmit={save} noValidate className="flex flex-col gap-4">
      <Field id="money-list-name" label="Name" strong maxLength={40} autoComplete="off" placeholder="Side project" data-autofocus error={error} value={name} onChange={(event) => setName(event.target.value)} />
      <TonePicker name="money-list-colour" value={colour} onChange={setColour} />
      <div className="flex min-h-11 items-center gap-3">
        <span aria-hidden className="flex-1">
          <span className="block font-medium">Counts as profit</span>
          <span className="text-small block text-ink-2">What it makes less what it costs, on the Money page</span>
        </span>
        <Toggle id="money-list-profit" label="Counts as profit" checked={countsAsProfit} onChange={setCounts} />
      </div>
    </form>
  );
}
