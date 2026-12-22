"use client";

import { ChevronRight, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/Button";
import { Field } from "@/components/Field";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { createTemplate, deleteTemplate, restoreTemplate, updateTemplate } from "@/server/actions/templates";
import type { ListItem } from "@/server/services/lists";
import type { TemplateInput, TemplateItem } from "@/server/services/templates";
import { PRIORITY_OPTIONS } from "../TaskFields";

const TEMPLATE_FORM_ID = "template-form";
const TASK_FORM_ID = "template-task-form";
const TEMPLATES = "/tasks/templates";

type Blueprint = TemplateItem["tasks"][number];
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


/** A template and its tasks, each a number of days after the start. Tap one for its time, list and priority. */
export function TemplateEditor({ template, lists }: { template: TemplateItem | null; lists: ListItem[] }) {
  const toast = useToast();
  const router = useRouter();
  const [name, setName] = useState(template?.name ?? "");
  const [tasks, setTasks] = useState(() => template?.tasks.map((task, index) => toDraft(index, task)) ?? []);
  const [open, setOpen] = useState<BlueprintDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const nextKey = useRef(tasks.length);
  const isNew = open !== null && !tasks.some(({ key }) => key === open.key);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const input: TemplateInput = { name, tasks: tasks.map(fromDraft) };
    const result = template ? await updateTemplate(template.id, input) : await createTemplate(input);
    setSaving(false);
    if (result.ok) router.push(TEMPLATES);
    else toast(result.error, { tone: "error" });
  }

  async function remove(gone: TemplateItem) {
    const result = await deleteTemplate(gone.id);
    if (!result.ok) return toast(result.error, { tone: "error" });
    router.push(TEMPLATES);
    toast(`${gone.name} deleted`, {
      action: {
        label: "Undo",
        onClick: async () => {
          const undone = await restoreTemplate(gone.id);
          if (!undone.ok) toast(undone.error, { tone: "error" });
        },
      },
    });
  }

  function keep(task: BlueprintDraft) {
    setTasks((all) => (all.some(({ key }) => key === task.key) ? all.map((one) => (one.key === task.key ? task : one)) : [...all, task]));
    setOpen(null);
  }

  /** "!! · College · 12:00" */
  const detail = ({ priority, listId, days, time }: BlueprintDraft) =>
    [priority > 0 && "!".repeat(priority), lists.find((list) => String(list.id) === listId)?.name, days !== "" && time].filter(Boolean).join(" · ");

  const save = (
    <Button type="submit" form={TEMPLATE_FORM_ID} size="small" working={saving} disabled={tasks.length === 0}>
      {saving ? "Saving…" : "Save"}
    </Button>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={template?.name ?? "New template"}
        back={{ href: TEMPLATES, label: "Templates" }}
        subtitle={tasks.length > 0 ? `${tasks.length} ${tasks.length === 1 ? "task" : "tasks"}` : "Days count from the date you pick when you use it"}
        actions={save}
      />
      <form id={TEMPLATE_FORM_ID} onSubmit={submit} className="desk:max-w-160">
        <Field id="template-name" label="Name" strong required maxLength={60} placeholder="Weekend away" value={name} onChange={(e) => setName(e.target.value)} />
      </form>
      <div className="flex flex-col gap-3 desk:max-w-160">
        {tasks.length > 0 && (
          <ListGroup label="Tasks">
            {tasks.map((task) => (
              <ListRow
                key={task.key}
                title={task.title}
                subtitle={detail(task)}
                onClick={() => setOpen(task)}
                after={
                  <span className="flex shrink-0 items-center gap-2 text-sm text-ink-2">
                    {task.days === "" ? "no date" : <>day <span className="mono min-w-6 text-right text-xl text-ink">{task.days}</span></>}
                    <ChevronRight aria-hidden strokeWidth={1.8} className="size-4.5 text-ink-3" />
                  </span>
                }
              />
            ))}
          </ListGroup>
        )}
        <Button variant="quiet" onClick={() => setOpen(toDraft(nextKey.current++))}>
          <Plus aria-hidden strokeWidth={1.8} className="size-5" />
          Add a task
        </Button>
        {template && <Button variant="ghost" onClick={() => remove(template)} className="self-center text-danger!">Delete template</Button>}
      </div>

      <Sheet
        open={open !== null}
        onClose={() => setOpen(null)}
        title={isNew ? "New task" : "Edit task"}
        primaryAction={{ label: isNew ? "Add task" : "Done", form: TASK_FORM_ID }}
        secondaryAction={isNew ? undefined : { label: "Remove", onClick: () => (setTasks((all) => all.filter(({ key }) => key !== open?.key)), setOpen(null)) }}
      >
        {open && (
          <form
            id={TASK_FORM_ID}
            onSubmit={(event) => {
              event.preventDefault();
              keep(open);
            }}
            className="flex flex-col gap-4"
          >
            <Field id="template-title" label="Title" data-autofocus={isNew || undefined} strong required maxLength={200} value={open.title} onChange={(e) => setOpen({ ...open, title: e.target.value })} />
            <div className="grid grid-cols-2 gap-3">
              <Field id="template-days" label="Days after the start" type="number" inputMode="numeric" figure min={0} max={365} placeholder="No date" value={open.days} onChange={(e) => setOpen({ ...open, days: e.target.value })} />
              <Field id="template-time" label="Time" type="time" figure disabled={open.days === ""} value={open.time} onChange={(e) => setOpen({ ...open, time: e.target.value })} />
            </div>
            <Field as="select" id="template-list" label="List" value={open.listId} onChange={(e) => setOpen({ ...open, listId: e.target.value })}>
              {lists.map((list) => (
                <option key={list.id} value={list.isInbox ? "" : list.id}>{list.name}</option>
              ))}
            </Field>
            <SegmentedControl name="template-priority" legend="Priority" options={PRIORITY_OPTIONS} value={open.priority} onChange={(priority) => setOpen({ ...open, priority })} />
          </form>
        )}
      </Sheet>
    </div>
  );
}
