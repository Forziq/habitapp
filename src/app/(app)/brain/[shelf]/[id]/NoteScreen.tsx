"use client";

import { Check, ListPlus, Pencil, Trash2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { startTransition, useState } from "react";
import { AskClaude } from "@/components/AskClaude";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Menu } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { useOpenKey } from "@/components/useSheetDialog";
import { addedBy, BRAIN_WORDS, type Expansion } from "@/lib/brain";
import { dayMonth, fullDate } from "@/lib/dates";
import { askAbout, cancelAsk, decideTask, deleteBrainItem, keepDraft, restoreBrainItem, taskFromIdea, updateBrainItem } from "@/server/actions/brain";
import type { AskState, BrainView } from "@/server/services/brain";
import { KeepOrNot, LinkedPanel, useChange } from "../../Linked";
import { StillTrue } from "../../Notes";
import type { CategoryView } from "@/server/services/idea-categories";
import { NoteSheet } from "../../NoteSheet";

/** A sentence this short is set big. */
const SHORT = 60;
/** A note longer than this starts folded. */
const LONG_NOTE = 400;

const reasonOf = ({ stopped }: AskState) => (stopped?.by === "claude" ? stopped.reason : null);

/** One idea, lesson or memory: the sentence, what is under it, what it belongs with and what Claude can do with it. */
export function NoteScreen({ today, item, categories }: { today: string; item: BrainView; categories: CategoryView[] }) {
  const router = useRouter();
  const toast = useToast();
  const change = useChange();
  const [editing, setEditing] = useState(false);
  const [making, setMaking] = useState(false);
  const editKey = useOpenKey(editing);
  const { id, kind, text, note, date, draft, writtenBy, source, photo, links, expansion, expanding, connecting } = item;
  const { one, many, shelf } = BRAIN_WORDS[kind];
  // Back to the category he came from.
  const search = useSearchParams()?.toString();
  const back = { href: `/brain/${shelf}${search ? `?${search}` : ""}`, label: many };

  function remove() {
    startTransition(async () => {
      const result = await deleteBrainItem(id);
      if (!result.ok) return toast(result.error, { tone: "error" });
      router.push(back.href);
      toast(draft ? "Draft removed" : `${one} deleted`, { action: { label: "Undo", onClick: () => change(() => restoreBrainItem(id)) } });
    });
  }

  function makeTask() {
    pressField();
    setMaking(true);
    startTransition(async () => {
      const result = await taskFromIdea(id);
      setMaking(false);
      if (!result.ok) return toast(result.error, { tone: "error" });
      toast("Task added", { action: { label: "Open", onClick: () => router.push(result.data) } });
    });
  }

  const when = date.slice(0, 4) === today.slice(0, 4) ? dayMonth(date) : fullDate(date);
  // What has a page of its own is among the links.
  const from = source?.type === "capture" ? "Captured" : null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={draft ? `Draft ${one.toLowerCase()}` : one}
        back={back}
        backOnPhoneOnly
        eyebrow="Brain"
        actions={
          !draft && (
            <>
              <IconButton label="Edit" onClick={() => setEditing(true)} icon={<Pencil aria-hidden strokeWidth={1.8} className="size-4.5" />} />
              <Menu label={`More about this ${one.toLowerCase()}`} items={[{ label: "Delete", icon: Trash2, tone: "danger", onSelect: remove }]} />
            </>
          )
        }
      />
      <div className={`flex flex-col gap-6 ${draft ? "" : "wide:grid wide:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] wide:items-start"}`}>
        <div className="flex min-w-0 flex-col gap-6">
          <Card as="section" hero aria-label={one} className={`flex flex-col gap-5 p-5 desk:p-7 ${draft ? "border-[1.5px]! border-dashed! border-ink-3!" : ""}`}>
            <div className="flex flex-col gap-2">
              {(writtenBy || item.done) && <span className="flex flex-wrap gap-2">{item.done && <Badge tone="good">Done</Badge>}{writtenBy && <Badge tone="good">{addedBy(writtenBy)}</Badge>}</span>}
              <p className={`text-pretty wrap-anywhere ${text.length <= SHORT ? "text-[1.625rem] font-semibold leading-8 tracking-[-0.02em]" : "text-title"}`}>{text}</p>
              <p className="text-sm text-ink-2 wrap-anywhere">{[from, when, item.category?.name].filter(Boolean).join(" · ")}</p>
            </div>
            {photo && (
              <a href={photo.full} target="_blank" rel="noreferrer" className="self-start rounded-field">
                {/* eslint-disable-next-line @next/next/no-img-element -- a signed link to the app's own storage */}
                <img src={photo.thumb} alt="Its photo, open full size" loading="lazy" className="max-h-56 rounded-field border border-line object-cover" />
              </a>
            )}
            {draft ? (
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => change(() => keepDraft(id), pressField)}>Keep it</Button>
                <Button variant="quiet" onClick={() => setEditing(true)}>Edit</Button>
                <Button variant="quiet" onClick={remove}>Remove</Button>
              </div>
            ) : kind === "lesson" ? (
              <span><StillTrue id={id} stillTrue={item.stillTrue} primary /></span>
            ) : (
              kind === "idea" && (item.done ? (
                <span><Button variant="quiet" onClick={() => change(() => updateBrainItem(id, { done: false }))}>Not done after all</Button></span>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button working={making} onClick={makeTask}><ListPlus aria-hidden strokeWidth={1.8} className="size-4.5" />{making ? "Saving…" : "Make it a task"}</Button>
                  <Button variant="quiet" onClick={() => change(() => updateBrainItem(id, { done: true }), pressField)}><Check aria-hidden strokeWidth={2.4} className="size-4.5" />Mark as done</Button>
                </div>
              ))
            )}
          </Card>
          {note && <NoteText note={note} />}
          {expansion && !draft && kind === "idea" && <NextSteps id={id} expansion={expansion} />}
        </div>
        {draft ? (
          links.length > 0 && <LinkedPanel of={{ type: "brain", id }} links={links} />
        ) : (
          <div className="flex min-w-0 flex-col gap-6">
            <LinkedPanel of={{ type: "brain", id }} links={links} add />
            <Section label="Ask Claude">
              {kind === "idea" && <AskClaude label={expansion ? "Expand it again" : "Expand this idea"} queued={expanding.queued} closed={reasonOf(expanding)} onAsk={() => askAbout(id, "expand_idea")} onCancel={() => cancelAsk(id, "expand_idea")} />}
              <AskClaude label="Find connections" queued={connecting.queued} closed={reasonOf(connecting)} onAsk={() => askAbout(id, "find_connections")} onCancel={() => cancelAsk(id, "find_connections")} />
            </Section>
          </div>
        )}
      </div>
      <NoteSheet key={editKey} open={editing} onClose={() => setEditing(false)} kind={kind} item={item} categories={categories} />
    </div>
  );
}

/** Five lines of a long note, then the rest on request. */
function NoteText({ note }: { note: string }) {
  const [open, setOpen] = useState(note.length <= LONG_NOTE);
  return (
    <Section label="Note">
      <Card className="flex flex-col items-start gap-2 p-5">
        <p className={`w-full whitespace-pre-line wrap-anywhere ${open ? "" : "line-clamp-5"}`}>{note}</p>
        {!open && <Button variant="ghost" size="small" onClick={() => setOpen(true)} className="-mb-2 -ml-3.5">Read on</Button>}
      </Card>
    </Section>
  );
}

/** What Claude made of an idea, apart from Egor's own words. A task is only added when he says so. */
function NextSteps({ id, expansion: { steps, tasks, by } }: { id: number; expansion: Expansion }) {
  const change = useChange();
  const shown = tasks.map((task, index) => ({ ...task, index })).filter((task) => task.state !== "dropped");
  return (
    <Section label="Next steps" aside={<Badge tone="good">{addedBy(by)}</Badge>}>
      <Card className="p-5">
        <ol className="flex flex-col gap-3">
          {steps.map((step, index) => (
            <li key={index} className="flex gap-3">
              <span aria-hidden className="mono w-5 shrink-0 text-sm leading-6 text-ink-2">{index + 1}</span>
              <span className="min-w-0 wrap-anywhere">{step}</span>
            </li>
          ))}
        </ol>
      </Card>
      {shown.length > 0 && (
        <ListGroup label="Suggested tasks">
          {shown.map(({ title, state, index }) => (
            <ListRow
              key={index}
              title={title}
              trailing={state === "added" ? <Badge tone="good">Added</Badge> : <KeepOrNot keep="Add" what={title} onKeep={() => change(() => decideTask(id, index, true), pressField)} onRemove={() => change(() => decideTask(id, index, false))} />}
            />
          ))}
        </ListGroup>
      )}
    </Section>
  );
}
