"use client";

import { LayoutTemplate, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { Field } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { useOpenKey } from "@/components/useSheetDialog";
import { dayMonth, longDate } from "@/lib/dates";
import { addDays } from "@/lib/day";
import { applyTemplate } from "@/server/actions/templates";
import type { TemplateItem } from "@/server/services/templates";

const APPLY_FORM_ID = "apply-template-form";

const plural = (n: number, thing: string) => `${n} ${n === 1 ? thing : `${thing}s`}`;

/** How many days after the start its last task falls. */
const lastDay = (template: TemplateItem) => Math.max(0, ...template.tasks.map((task) => task.offsetDays ?? 0));

/** Sets of tasks that are often added together. */
export function TemplatesView({ templates, today }: { templates: TemplateItem[]; today: string }) {
  const [using, setUsing] = useState<TemplateItem | null>(null);
  const sheetKey = useOpenKey(using !== null);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Templates"
        back={{ href: "/tasks/inbox", label: "Tasks" }}
        actions={<IconButton label="New template" href="/tasks/templates/new" icon={<Plus aria-hidden strokeWidth={1.8} className="size-5" />} />}
      />
      {templates.length === 0 ? (
        <EmptyState icon={LayoutTemplate} title="No templates yet" message="A set of tasks you often add together, like packing for a trip.">
          <Button href="/tasks/templates/new">
            <Plus aria-hidden strokeWidth={1.8} className="size-5" />
            New template
          </Button>
        </EmptyState>
      ) : (
        <ListGroup label="Templates">
          {templates.map((template) => {
            const last = lastDay(template);
            return (
              <ListRow
                key={template.id}
                tall
                title={template.name}
                subtitle={`${plural(template.tasks.length, "task")}${last > 0 ? ` · ${plural(last, "day")}` : ""}`}
                trailing={
                  <>
                    <IconButton label={`Edit ${template.name}`} href={`/tasks/templates/${template.id}`} icon={<Pencil aria-hidden strokeWidth={1.8} className="size-4.5" />} />
                    <Button size="small" aria-label={`Use ${template.name}`} onClick={() => setUsing(template)}>Use</Button>
                  </>
                }
              />
            );
          })}
        </ListGroup>
      )}
      <UseTemplateSheet key={sheetKey} template={using} today={today} onClose={() => setUsing(null)} />
    </div>
  );
}

/** Pick a start date and the real dates fill in before anything is added. */
function UseTemplateSheet({ template, today, onClose }: { template: TemplateItem | null; today: string; onClose: () => void }) {
  const toast = useToast();
  const [start, setStart] = useState(today);
  const [saving, setSaving] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving || !template) return;
    setSaving(true);
    const result = await applyTemplate(template.id, start);
    setSaving(false);
    if (!result.ok) return toast(result.error, { tone: "error" });
    onClose();
    toast(`${plural(result.data, "task")} added from ${template.name}`);
  }

  return (
    <Sheet
      open={template !== null}
      onClose={onClose}
      title={template?.name ?? ""}
      intro={template && start ? `${plural(template.tasks.length, "task")}, the last on ${longDate(addDays(start, lastDay(template)))}` : undefined}
      primaryAction={{ label: saving ? "Adding…" : `Add ${plural(template?.tasks.length ?? 0, "task")}`, working: saving, form: APPLY_FORM_ID }}
    >
      {template && (
        <form id={APPLY_FORM_ID} onSubmit={submit} className="flex flex-col gap-3">
          <Field id="template-start" label="Start date" type="date" figure required value={start} onChange={(e) => setStart(e.target.value)} />
          <ul aria-label="Tasks to add" className="flex flex-col divide-y divide-line">
            {template.tasks.map((task, index) => (
              <li key={index} className="flex min-h-11 items-center justify-between gap-3 py-2 text-control">
                <span className="wrap-anywhere">{task.title}</span>
                <span className="mono text-small shrink-0 text-ink-2">
                  {task.offsetDays === null || !start ? "No date" : [dayMonth(addDays(start, task.offsetDays)), task.dueTime].filter(Boolean).join(" ")}
                </span>
              </li>
            ))}
          </ul>
        </form>
      )}
    </Sheet>
  );
}
