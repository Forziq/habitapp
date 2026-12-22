"use client";

import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/Badge";
import { Field, fieldClass } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import { pressField } from "@/components/shell/press";
import { Sheet } from "@/components/Sheet";
import { PriorityMark } from "@/components/TaskRow";
import { PickMark } from "@/components/Tick";
import { useToast } from "@/components/Toast";
import { whenLabel } from "@/components/QuickAdd";
import { useOpenKey } from "@/components/useSheetDialog";
import { PASTE_MAX_LENGTH } from "@/lib/ai";
import { ENERGY_LABELS, ENERGY_LEVELS, type Energy } from "@/lib/energy";
import { addFoundTasks, readTasks } from "@/server/actions/ai";
import type { FoundTask } from "@/server/services/ai-paste";
import type { ListItem } from "@/server/services/lists";
import { DueChips, PRIORITY_OPTIONS } from "./TaskFields";

const ENERGY_OPTIONS: { value: Energy | ""; label: string }[] = [{ value: "", label: "Not set" }, ...ENERGY_LEVELS.map((value) => ({ value, label: ENERGY_LABELS[value] }))];

type Props = { open: boolean; onClose: () => void; lists: ListItem[]; today: string };

/** Any text in, tasks out: OpenRouter reads it, Egor checks what it found, then they're added. */
export function PasteSheet(props: Props) {
  // The text and what was found are gone once it closes.
  return <PasteSteps key={useOpenKey(props.open)} {...props} />;
}

function PasteSteps({ open, onClose, lists, today }: Props) {
  const toast = useToast();
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ task: FoundTask; keep: boolean }[] | null>(null);
  const [opened, setOpened] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const kept = found?.filter(({ keep }) => keep) ?? [];

  async function read() {
    setBusy(true);
    const result = await readTasks(text).catch(() => ({ ok: false as const, error: "That didn’t work. Try again." }));
    setBusy(false);
    if (!result.ok) return toast(result.error, { tone: "error" });
    setFound(result.data.map((task) => ({ task, keep: true })));
  }

  async function add() {
    setBusy(true);
    const result = await addFoundTasks(kept.map(({ task }) => task));
    setBusy(false);
    if (!result.ok) return toast(result.error, { tone: "error" });
    onClose();
    pressField();
    toast(result.data.added === 1 ? "Added 1 task" : `Added ${result.data.added} tasks`);
  }

  const change = (at: number, patch: Partial<FoundTask>) => setFound((all) => all!.map((one, index) => (index === at ? { ...one, task: { ...one.task, ...patch } } : one)));

  if (!found) {
    return (
      <Sheet
        open={open}
        onClose={onClose}
        title="Paste text"
        intro="An email, a handout or a brain-dump. You check the tasks before they’re added."
        primaryAction={{ label: busy ? "Reading…" : "Find tasks", onClick: read, working: busy, disabled: text.trim() === "" }}
      >
        <textarea
          aria-label="Text to read"
          data-autofocus
          rows={8}
          maxLength={PASTE_MAX_LENGTH}
          value={text}
          readOnly={busy}
          onChange={(e) => setText(e.target.value)}
          className={`${fieldClass} resize-none py-3`}
        />
        <p className="text-small mt-2 text-ink-2">Sent to OpenRouter, not stored here.</p>
      </Sheet>
    );
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Paste text"
      heading={found.length === 1 ? "1 task found" : `${found.length} tasks found`}
      intro="Untick what you don’t want. Open one to change it."
      detent="large"
      primaryAction={{ label: busy ? "Adding…" : kept.length === 1 ? "Add 1 task" : `Add ${kept.length} tasks`, onClick: add, working: busy, disabled: kept.length === 0 || kept.some(({ task }) => task.title.trim() === "") }}
      secondaryAction={{ label: "Back", onClick: () => setFound(null), disabled: busy }}
    >
      <ul aria-label="Tasks found" className="divide-y divide-line">
        {found.map(({ task, keep }, index) => (
          <li key={index} className="py-1">
            <div className="flex items-center gap-1">
              <label className="-ml-2 grid size-11 shrink-0 cursor-pointer place-items-center rounded-field has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent">
                <input
                  type="checkbox"
                  aria-label={`Keep ${task.title}`}
                  checked={keep}
                  onChange={() => setFound(found.map((one, at) => (at === index ? { ...one, keep: !keep } : one)))}
                  className="sr-only"
                />
                <PickMark picked={keep} />
              </label>
              <button
                type="button"
                aria-expanded={opened === index}
                onClick={() => setOpened(opened === index ? null : index)}
                className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-field py-2 pl-1 text-left"
              >
                <span className="min-w-0 flex-1">
                  <span className={`block font-medium wrap-anywhere ${keep ? "" : "text-ink-3 line-through"}`}>{task.title || "No title"}</span>
                  <FoundFacts task={task} lists={lists} today={today} />
                </span>
                <ChevronDown aria-hidden strokeWidth={1.8} className={`size-4.5 shrink-0 text-ink-3 transition-transform duration-base ease-standard ${opened === index ? "rotate-180" : ""}`} />
              </button>
            </div>
            {opened === index && <FoundFields task={task} lists={lists} today={today} onChange={(patch) => change(index, patch)} />}
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

/** When, where and how hard, under a found task's title. */
function FoundFacts({ task, lists, today }: { task: FoundTask; lists: ListItem[]; today: string }) {
  const list = lists.find((one) => one.id === task.listId);
  return (
    <span className="mt-1 flex flex-wrap items-center gap-1.5">
      <Badge>{whenLabel(task, today) || "No date"}</Badge>
      {list && !list.isInbox && <Badge>{list.name}</Badge>}
      {task.priority > 0 && <Badge><PriorityMark priority={task.priority} /></Badge>}
      {task.energy && <Badge>{ENERGY_LABELS[task.energy]} energy</Badge>}
    </span>
  );
}

function FoundFields({ task, lists, today, onChange }: { task: FoundTask; lists: ListItem[]; today: string; onChange: (patch: Partial<FoundTask>) => void }) {
  return (
    <div className="fade-in flex flex-col gap-4 pb-4 pt-2">
      <Field id="found-title" label="Title" maxLength={200} value={task.title} onChange={(e) => onChange({ title: e.target.value })} strong />
      <DueChips optional value={task.dueDate ?? ""} today={today} onChange={(date) => onChange({ dueDate: date || null, ...(!date && { dueTime: null }) })} />
      <div className="grid grid-cols-2 gap-3">
        <Field id="found-time" label="Time" type="time" figure disabled={!task.dueDate} value={task.dueTime ?? ""} onChange={(e) => onChange({ dueTime: e.target.value || null })} />
        <Field as="select" id="found-list" label="List" value={task.listId} onChange={(e) => onChange({ listId: Number(e.target.value) })}>
          {lists.map((list) => (
            <option key={list.id} value={list.id}>{list.name}</option>
          ))}
        </Field>
      </div>
      <SegmentedControl name="found-priority" legend="Priority" options={PRIORITY_OPTIONS} value={task.priority} onChange={(priority) => onChange({ priority })} />
      <SegmentedControl name="found-energy" legend="Energy it takes" options={ENERGY_OPTIONS} value={task.energy ?? ""} onChange={(energy) => onChange({ energy: energy || null })} />
      <Field as="textarea" id="found-notes" label="Notes" rows={3} maxLength={2000} value={task.notes} onChange={(e) => onChange({ notes: e.target.value })} />
    </div>
  );
}
