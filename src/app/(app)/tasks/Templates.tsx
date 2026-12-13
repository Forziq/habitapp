"use client";

import { Plus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { Field } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Sheet } from "@/components/Sheet";
import { PriorityBadge } from "@/components/TaskRow";
import { useToast } from "@/components/Toast";
import { whenLabel } from "@/components/QuickAdd";
import { addDays } from "@/lib/day";
import { applyTemplate, createTemplate, deleteTemplate, restoreTemplate, updateTemplate } from "@/server/actions/templates";
import type { ListItem } from "@/server/services/lists";
import type { TemplateInput, TemplateItem } from "@/server/services/templates";
import { DueChips, PRIORITIES } from "./TaskFields";

const TEMPLATE_FORM_ID = "template-form";
const APPLY_FORM_ID = "apply-template-form";

type Blueprint = TemplateItem["tasks"][number];
type Step = { name: "list" } | { name: "use"; template: TemplateItem } | { name: "edit"; template: TemplateItem | null };

const plural = (n: number) => `${n} ${n === 1 ? "task" : "tasks"}`;

/** "+3d 09:00", the way a template's dates are written. */
function offsetLabel({ offsetDays, dueTime }: Pick<Blueprint, "offsetDays" | "dueTime">): string {
  return offsetDays === null ? "No date" : [`+${offsetDays}d`, dueTime].filter(Boolean).join(" ");
}

type Props = { open: boolean; onClose: () => void; templates: TemplateItem[]; lists: ListItem[]; today: string };

/** The list of templates, and from there using one or editing it. One sheet is open at a time. */
export function Templates({ open, onClose, templates, lists, today }: Props) {
  const toast = useToast();
  const [step, setStep] = useState<Step>({ name: "list" });
  const toList = () => setStep({ name: "list" });

  async function remove(template: TemplateItem) {
    toList();
    const result = await deleteTemplate(template.id);
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast(`${template.name} deleted`, {
      action: {
        label: "Undo",
        onClick: async () => {
          const undone = await restoreTemplate(template.id);
          if (!undone.ok) toast(undone.error, { tone: "error" });
        },
      },
    });
  }

  return (
    <>
      <Sheet open={open && step.name === "list"} onClose={onClose} title="Templates" cancelLabel="Done">
        <div className="space-y-3.5">
          {templates.length > 0 ? (
            <ListGroup label="Templates">
              {templates.map((template) => (
                <ListRow key={template.id} title={template.name} subtitle={plural(template.tasks.length)} disclosure onClick={() => setStep({ name: "use", template })} />
              ))}
            </ListGroup>
          ) : (
            <EmptyState title="No templates yet" message="Save tasks you often add together, like packing for a trip, and add them all at once." />
          )}
          <Button variant="quiet" onClick={() => setStep({ name: "edit", template: null })} className="w-full">
            <Plus aria-hidden strokeWidth={1.75} className="size-5" />
            New template
          </Button>
        </div>
      </Sheet>
      <UseTemplateSheet
        template={open && step.name === "use" ? step.template : null}
        lists={lists}
        today={today}
        onBack={toList}
        onDone={() => {
          toList();
          onClose();
        }}
        onEdit={(template) => setStep({ name: "edit", template })}
        onDelete={remove}
      />
      <Sheet
        open={open && step.name === "edit"}
        onClose={toList}
        title={step.name === "edit" && step.template ? "Edit template" : "New template"}
        detent="large"
        primaryAction={{ label: "Save", desktopLabel: "Save template", form: TEMPLATE_FORM_ID }}
      >
        {step.name === "edit" && <TemplateForm key={step.template?.id} template={step.template} lists={lists} onDone={toList} />}
      </Sheet>
    </>
  );
}

type UseProps = {
  template: TemplateItem | null;
  lists: ListItem[];
  today: string;
  onBack: () => void;
  onDone: () => void;
  onEdit: (template: TemplateItem) => void;
  onDelete: (template: TemplateItem) => void;
};

function UseTemplateSheet({ template, onBack, ...rest }: UseProps) {
  return (
    <Sheet
      open={template !== null}
      onClose={onBack}
      title={template?.name ?? ""}
      cancelLabel="Back"
      detent="large"
      primaryAction={{ label: "Add", desktopLabel: template ? `Add ${plural(template.tasks.length)}` : "Add", form: APPLY_FORM_ID }}
    >
      {template && <UseTemplateForm key={template.id} template={template} {...rest} />}
    </Sheet>
  );
}

function UseTemplateForm({ template, lists, today, onDone, onEdit, onDelete }: Omit<UseProps, "template" | "onBack"> & { template: TemplateItem }) {
  const toast = useToast();
  const [start, setStart] = useState(today);
  const [saving, setSaving] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const result = await applyTemplate(template.id, start);
    setSaving(false);
    if (!result.ok) return toast(result.error, { tone: "error" });
    onDone();
    toast(`${plural(result.data)} added from ${template.name}`);
  }

  return (
    <form id={APPLY_FORM_ID} onSubmit={submit} className="space-y-3.5 desk:space-y-4">
      {/* There is always a start date, so tapping the chosen one keeps it. */}
      <DueChips legend="Start" value={start} today={today} onChange={(date) => date && setStart(date)} />
      <ListGroup label="Tasks to add">
        {template.tasks.map((task, index) => (
          <ListRow
            key={index}
            title={task.title}
            subtitle={
              <>
                <span className="text-data">
                  {task.offsetDays === null ? "No date" : whenLabel({ dueDate: addDays(start, task.offsetDays), dueTime: task.dueTime }, today)}
                </span>
                {` · ${lists.find((list) => list.id === task.listId)?.name ?? "Inbox"}`}
              </>
            }
            trailing={task.priority > 0 && <PriorityBadge priority={task.priority} />}
          />
        ))}
      </ListGroup>
      <div className="flex gap-2 pt-1">
        <Button variant="danger" onClick={() => onDelete(template)} className="flex-1">Delete template</Button>
        <Button variant="quiet" onClick={() => onEdit(template)} className="flex-1">Edit template</Button>
      </div>
    </form>
  );
}

type BlueprintDraft = { key: number; title: string; days: string; time: string; listId: string; priority: number };

const toDraft = (key: number, task?: Blueprint): BlueprintDraft => ({
  key,
  title: task?.title ?? "",
  days: task ? String(task.offsetDays ?? "") : "0",
  time: task?.dueTime ?? "",
  listId: String(task?.listId ?? ""),
  priority: task?.priority ?? 0,
});

const fromDraft = ({ title, days, time, listId, priority }: BlueprintDraft): Blueprint => ({
  title,
  offsetDays: days === "" ? null : Number(days),
  dueTime: days === "" || time === "" ? null : time,
  listId: listId === "" ? null : Number(listId),
  priority,
});

function TemplateForm({ template, lists, onDone }: { template: TemplateItem | null; lists: ListItem[]; onDone: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(template?.name ?? "");
  const [tasks, setTasks] = useState(() => template?.tasks.map((task, index) => toDraft(index, task)) ?? [toDraft(0)]);
  const [saving, setSaving] = useState(false);
  const nextKey = useRef(tasks.length);

  const change = (key: number, patch: Partial<BlueprintDraft>) => setTasks((all) => all.map((task) => (task.key === key ? { ...task, ...patch } : task)));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const input: TemplateInput = { name, tasks: tasks.map(fromDraft) };
    const result = template ? await updateTemplate(template.id, input) : await createTemplate(input);
    setSaving(false);
    if (result.ok) onDone();
    else toast(result.error, { tone: "error" });
  }

  return (
    <form id={TEMPLATE_FORM_ID} onSubmit={submit} className="space-y-3.5 desk:space-y-4">
      <Field id="template-name" label="Name" strong data-autofocus={!template || undefined} required maxLength={60} placeholder="Weekend away" value={name} onChange={(e) => setName(e.target.value)} />
      <p className="text-small text-ink-2">Days count from the date you pick when you use the template. Leave them empty for no date.</p>
      {tasks.map((task, index) => (
        <fieldset key={task.key} className="relative rounded-card border border-line p-3">
          <legend className="sr-only">{`Task ${index + 1}`}</legend>
          <div className="mb-1.5 flex min-h-11 items-center justify-between">
            <span aria-hidden className="text-data text-ink-3">{offsetLabel(fromDraft(task))}</span>
            {tasks.length > 1 && (
              <IconButton
                variant="plain"
                label={`Remove task ${index + 1}`}
                onClick={() => setTasks((all) => all.filter(({ key }) => key !== task.key))}
                icon={<Trash2 aria-hidden strokeWidth={1.75} className="size-5" />}
                className="-mr-2 text-danger!"
              />
            )}
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <Field id={`template-title-${task.key}`} label="Title" required maxLength={200} value={task.title} onChange={(e) => change(task.key, { title: e.target.value })} className="col-span-2" />
            <Field
              id={`template-days-${task.key}`}
              label="Days after start"
              type="number"
              inputMode="numeric"
              figure
              min={0}
              max={365}
              value={task.days}
              onChange={(e) => change(task.key, { days: e.target.value })}
            />
            <Field
              id={`template-time-${task.key}`}
              label="Time"
              type="time"
              figure
              disabled={task.days === ""}
              value={task.time}
              onChange={(e) => change(task.key, { time: e.target.value })}
            />
            <Field as="select" id={`template-list-${task.key}`} label="List" value={task.listId} onChange={(e) => change(task.key, { listId: e.target.value })}>
              {lists.map((list) => (
                <option key={list.id} value={list.isInbox ? "" : list.id}>{list.name}</option>
              ))}
            </Field>
            <Field as="select" id={`template-priority-${task.key}`} label="Priority" value={task.priority} onChange={(e) => change(task.key, { priority: Number(e.target.value) })}>
              {PRIORITIES.map((label, value) => (
                <option key={label} value={value}>{label}</option>
              ))}
            </Field>
          </div>
        </fieldset>
      ))}
      <Button variant="quiet" onClick={() => setTasks((all) => [...all, toDraft(nextKey.current++)])} className="w-full">
        <Plus aria-hidden strokeWidth={1.75} className="size-5" />
        Add a task
      </Button>
    </form>
  );
}
