"use client";

import { Plus, Split, X } from "lucide-react";
import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { Field, FieldError } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { SortableGroup } from "@/components/SortableGroup";
import { useToast } from "@/components/Toast";
import { fullDate, relativeDay } from "@/lib/dates";
import { HOME_CURRENCY } from "@/lib/money";
import { formatPercent, MAX_PARTS, WHOLE, type PartKind } from "@/lib/splits";
import { minorToDecimal, parseMoney } from "@/lib/trading";
import { archiveSplitGroup, createSplitGroup, deleteSavedSplit, restoreSavedSplit, updateSplitGroup } from "@/server/actions/money";
import type { SavedSplit, SplitGroupItem, SplitYear } from "@/server/services/splits";
import { BigAmount } from "../shared";
import { euro, PartRule, SplitParts } from "./parts";

const FORM_ID = "split-group-form";

type Props = { today: string; groups: SplitGroupItem[]; saved: SavedSplit[]; year: SplitYear };

/** The split groups, and what the kept splits came to. */
export function SplitsScreen({ today, groups, saved, year }: Props) {
  const toast = useToast();
  const [sheet, setSheet] = useState<{ group?: SplitGroupItem } | null>(null);
  const [shown, setShown] = useState<SavedSplit | null>(null);
  const [saving, setSaving] = useState(false);
  const active = groups.filter((group) => !group.archived);
  const archived = groups.filter((group) => group.archived);
  const dayName = (date: string) => (date.slice(0, 4) === today.slice(0, 4) ? relativeDay(date, today) : fullDate(date));

  async function archive(group: SplitGroupItem, on: boolean) {
    setSheet(null);
    const result = await archiveSplitGroup(group.id, on);
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast(on ? `${group.name} archived. Its kept splits stay` : `${group.name} is back`);
  }

  async function remove(split: SavedSplit) {
    setShown(null);
    const result = await deleteSavedSplit(split.id);
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast("Split removed", {
      action: {
        label: "Undo",
        onClick: async () => {
          const back = await restoreSavedSplit(split.id);
          if (!back.ok) toast(back.error, { tone: "error" });
        },
      },
    });
  }

  const plus = <Plus aria-hidden strokeWidth={1.8} className="size-5" />;
  const add = () => setSheet({});

  return (
    <div className="flex flex-col gap-6 desk:max-w-180">
      <PageHeader
        title="Splits"
        back={{ href: "/track/money", label: "Money" }}
        actions={active.length > 0 && <IconButton label="New group" onClick={add} icon={plus} />}
        desktopActions={active.length > 0 && <Button size="small" onClick={add}>{plus}New group</Button>}
      />
      {year.amountMinor > 0 && (
        <Card as="section" hero aria-label={`Split in ${year.year}`} className="flex flex-col gap-4 p-5 desk:p-8">
          <div>
            <h2 className="eyebrow text-ink-2!">Split in {year.year}</h2>
            <BigAmount amount={euro(year.amountMinor)} />
          </div>
          <SplitParts parts={year.parts} left={year.leftMinor} />
        </Card>
      )}
      {active.length === 0 ? (
        <EmptyState icon={Split} title="No groups yet" message="A group says how an amount is divided, like 30% tax and 70% spending.">
          <Button onClick={add}>{plus}Add a group</Button>
        </EmptyState>
      ) : (
        <Section label="Groups">
          <ListGroup label="Groups">
            {active.map((group) => (
              <ListRow
                key={group.id}
                tall
                disclosure
                onClick={() => setSheet({ group })}
                title={group.name}
                subtitle={<span className="line-clamp-2">{group.parts.map((part, index) => <span key={part.name}>{index > 0 && " · "}{part.name} <PartRule kind={part.kind} value={part.value} /></span>)}</span>}
              />
            ))}
          </ListGroup>
        </Section>
      )}
      {saved.length > 0 && (
        <Section label="Kept splits">
          <ListGroup label="Kept splits">
            {saved.map((split) => (
              <ListRow key={split.id} disclosure onClick={() => setShown(split)} title={split.groupName} subtitle={dayName(split.date)} after={<span className="figure-sm whitespace-nowrap">{euro(split.amountMinor)}</span>} />
            ))}
          </ListGroup>
        </Section>
      )}
      {archived.length > 0 && (
        <Section label="Archived">
          <ListGroup label="Archived">
            {archived.map((group) => (
              <ListRow
                key={group.id}
                title={<span className="text-ink-2">{group.name}</span>}
                trailing={<Button variant="quiet" size="small" aria-label={`Restore ${group.name}`} onClick={() => void archive(group, false)}>Restore</Button>}
              />
            ))}
          </ListGroup>
        </Section>
      )}
      <Sheet
        open={sheet !== null}
        onClose={() => setSheet(null)}
        title={sheet?.group ? "Edit group" : "New group"}
        primaryAction={{ label: saving ? "Saving…" : "Save", form: FORM_ID, working: saving }}
        secondaryAction={sheet?.group && { label: "Archive", onClick: () => void archive(sheet.group!, true), disabled: saving }}
      >
        {sheet && <GroupForm group={sheet.group} setSaving={setSaving} onDone={() => setSheet(null)} />}
      </Sheet>
      <Sheet open={shown !== null} onClose={() => setShown(null)} title={shown?.groupName ?? "Split"} intro={shown && dayName(shown.date)} secondaryAction={shown ? { label: "Remove", onClick: () => void remove(shown) } : undefined}>
        {shown && (
          <div className="flex flex-col gap-4">
            <p className="figure-lg text-center">{euro(shown.amountMinor)}</p>
            <SplitParts parts={shown.parts} left={shown.leftMinor} />
          </div>
        )}
      </Sheet>
    </div>
  );
}

type Draft = { id: number; name: string; kind: PartKind; value: string };

const asTyped = (kind: PartKind, value: number) => (kind === "percent" ? String(value / 100) : minorToDecimal(value, HOME_CURRENCY));

/** What the percentages come to while they're typed. */
function percentTyped(parts: Draft[]): number {
  return parts.reduce((sum, part) => {
    try {
      return part.kind === "percent" ? sum + Math.max(0, parseMoney(part.value.replace("%", "")) ?? 0) : sum;
    } catch {
      return sum; // Too large to count: saving says so.
    }
  }, 0);
}

function GroupForm({ group, setSaving, onDone }: { group?: SplitGroupItem; setSaving: (saving: boolean) => void; onDone: () => void }) {
  const [name, setName] = useState(group?.name ?? "");
  const [parts, setParts] = useState<Draft[]>(() => group?.parts.map((part, index) => ({ id: index + 1, name: part.name, kind: part.kind, value: asTyped(part.kind, part.value) })) ?? [1, 2].map((id) => ({ id, name: "", kind: "percent", value: "" })));
  const [error, setError] = useState<string>();

  // The form can be longer than the sheet, and Save is always in reach: what is wrong comes into view.
  const problem = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Braces, because some browsers return a promise here and an effect may not.
    problem.current?.scrollIntoView({ block: "nearest" });
  }, [error]);

  const change = (id: number, values: Partial<Draft>) => setParts(parts.map((part) => (part.id === id ? { ...part, ...values } : part)));
  const taken = percentTyped(parts);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(undefined);
    const filled = parts.filter((part) => part.name.trim() || part.value.trim());
    const input = { name, parts: filled.map((part) => ({ name: part.name, [part.kind === "percent" ? "percent" : "amount"]: part.value })) };
    const result = group ? await updateSplitGroup(group.id, input) : await createSplitGroup(input);
    setSaving(false);
    if (!result.ok) return setError(result.error);
    onDone();
  }

  return (
    <form id={FORM_ID} onSubmit={save} noValidate className="flex flex-col gap-4">
      {error && <div ref={problem}><FieldError>{error}</FieldError></div>}
      <Field id="split-group-name" label="Name" strong maxLength={40} autoComplete="off" placeholder="Trading payout" data-autofocus value={name} onChange={(event) => setName(event.target.value)} />
      <div className="flex flex-col gap-2">
        <p className="text-field-label">Parts</p>
        <SortableGroup
          label="Parts"
          items={parts}
          reordering={false}
          nameOf={(part) => part.name || "part"}
          onReorder={(ids) => setParts(ids.map((id) => parts.find((part) => part.id === id)!))}
          renderRow={(part, _controls, handle) => <PartFields part={part} number={parts.indexOf(part) + 1} handle={handle} onChange={(values) => change(part.id, values)} onRemove={parts.length > 1 ? () => setParts(parts.filter((one) => one.id !== part.id)) : undefined} />}
        />
        {parts.length < MAX_PARTS && (
          <Button variant="quiet" size="small" className="self-start" onClick={() => setParts([...parts, { id: Math.max(0, ...parts.map((part) => part.id)) + 1, name: "", kind: "percent", value: "" }])}>
            <Plus aria-hidden strokeWidth={1.8} className="size-4.5" />Add a part
          </Button>
        )}
      </div>
      <p role="status" className={`text-sm ${taken > WHOLE ? "text-danger" : "text-ink-2"}`}>
        <span className="mono">{formatPercent(taken)}</span> shared out, <span className="mono">{formatPercent(Math.abs(WHOLE - taken))}</span> {taken > WHOLE ? "too much" : "left over"}
      </p>
    </form>
  );
}

/** Dragging starts at the handle, so a field can be typed in and selected as usual. */
const keepFromDragging = { onMouseDown: (event: SyntheticEvent) => event.stopPropagation(), onTouchStart: (event: SyntheticEvent) => event.stopPropagation() };

function PartFields({ part, number, handle, onChange, onRemove }: { part: Draft; number: number; handle: React.ReactNode; onChange: (values: Partial<Draft>) => void; onRemove?: () => void }) {
  const id = `split-part-${part.id}`;
  return (
    <div className="flex items-start gap-2 px-3 py-3">
      <span className="mt-6.5">{handle}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-2" {...keepFromDragging}>
        <div className="flex items-end gap-1">
          <Field id={`${id}-name`} label={`Part ${number}`} className="flex-1" maxLength={40} autoComplete="off" placeholder="Tax" value={part.name} onChange={(event) => onChange({ name: event.target.value })} />
          {onRemove && <IconButton variant="plain" label={`Remove ${part.name || `part ${number}`}`} onClick={onRemove} icon={<X aria-hidden strokeWidth={1.8} className="size-5" />} />}
        </div>
        <div className="flex items-end gap-2">
          <Field id={`${id}-value`} label={part.kind === "percent" ? "Percentage" : "Amount in euro"} className="flex-1" figure inputMode="decimal" autoComplete="off" maxLength={14} placeholder={part.kind === "percent" ? "30" : "200.00"} value={part.value} onChange={(event) => onChange({ value: event.target.value })} />
          <SegmentedControl name={`${id}-kind`} legend={`Part ${number} is a`} hideLegend options={[{ value: "percent", label: <><span aria-hidden>%</span><span className="sr-only">Percentage</span></> }, { value: "fixed", label: <><span aria-hidden>€</span><span className="sr-only">Fixed amount</span></> }]} value={part.kind} onChange={(kind) => onChange({ kind })} className="w-26" />
        </div>
      </div>
    </div>
  );
}
