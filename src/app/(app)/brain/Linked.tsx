"use client";

import { Check, Plus, Search, X } from "lucide-react";
import { startTransition, useEffect, useState } from "react";
import { AskClaude } from "@/components/AskClaude";
import { Badge } from "@/components/Badge";
import { RECORD_ICONS } from "@/components/brain-icons";
import { Button } from "@/components/Button";
import { fieldClass } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Section } from "@/components/Section";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { useOpenKey } from "@/components/useSheetDialog";
import { addedBy, DRAFT_SOURCES, recordKey, type RecordRef, type Writer } from "@/lib/brain";
import { cancelLesson, deleteBrainItem, findLinkable, keepDraft, linkRecords, queueLesson, restoreBrainItem, setLink } from "@/server/actions/brain";
import type { ActionResult } from "@/server/actions/result";
import type { LessonDraft } from "@/server/services/brain";
import type { LinkView } from "@/server/services/links";
import type { RecordView } from "@/server/services/records";

/** Runs a change and says what went wrong, if anything did. */
export function useChange() {
  const toast = useToast();
  return (change: () => Promise<ActionResult>, done?: () => void) =>
    startTransition(async () => {
      const result = await change().catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Try again." }));
      if (result.ok) done?.();
      else toast(result.error, { tone: "error" });
    });
}

export function RecordTile({ icon }: Pick<RecordView, "icon">) {
  const Icon = RECORD_ICONS[icon];
  return <span className="grid size-10 place-items-center rounded-field bg-row text-ink-2"><Icon aria-hidden strokeWidth={1.8} className="size-5" /></span>;
}

/** Keep or not, for one thing Claude suggested. */
export function KeepOrNot({ what, onKeep, onRemove, keep = "Keep" }: { what: string; onKeep: () => void; onRemove: () => void; keep?: string }) {
  return (
    <span className="-ml-3 flex shrink-0">
      <button type="button" aria-label={`${keep}: ${what}`} onClick={onKeep} className="min-h-11 rounded-field px-3 text-sm font-medium text-accent">{keep}</button>
      <button type="button" aria-label={`Remove: ${what}`} onClick={onRemove} className="-mr-2 min-h-11 rounded-field px-3 text-sm font-medium text-ink-2">Remove</button>
    </span>
  );
}

/** What belongs with a record. add: something can be linked here. draft: a lesson can be drafted from it (undefined: not from this). */
export function LinkedPanel({ of, links, draft, add }: { of: RecordRef; links: LinkView[]; draft?: LessonDraft | null; add?: boolean }) {
  const toast = useToast();
  const change = useChange();
  const [linking, setLinking] = useState(false);
  const key = useOpenKey(linking);
  const drafted = draft?.text ? { id: draft.id, text: draft.text, writtenBy: draft.writtenBy! } : null;
  const source = DRAFT_SOURCES.filter((type) => type === of.type).map((type) => ({ type, id: of.id }))[0];

  function remove(link: LinkView & { id: number }) {
    change(() => setLink(link.id, "removed"), () => toast(link.suggested ? "Suggestion removed" : "Link removed", { action: { label: "Undo", onClick: () => change(() => setLink(link.id, link.suggested ? "suggested" : "kept")) } }));
  }

  return (
    <Section label="Linked">
      {(links.length > 0 || drafted || add) && (
        <ListGroup label="Linked">
          {drafted && (
            <Suggestion
              icon="lesson"
              title={drafted.text}
              href={`/brain/lessons/${drafted.id}`}
              what="Lesson"
              by={drafted.writtenBy}
              onKeep={() => change(() => keepDraft(drafted.id), pressField)}
              onRemove={() => change(() => deleteBrainItem(drafted.id), () => toast("Draft removed", { action: { label: "Undo", onClick: () => change(() => restoreBrainItem(drafted.id)) } }))}
            />
          )}
          {links.map((link) => {
            const { id, record, suggested, reason, writtenBy } = link;
            if (suggested && id !== null) {
              return <Suggestion key={id} icon={record.icon} title={record.title} href={record.href} what={record.detail} why={reason} by={writtenBy!} onKeep={() => change(() => setLink(id, "kept"), pressField)} onRemove={() => remove({ ...link, id })} />;
            }
            const origin = id === null && (of.type === "brain" ? "where it came from" : record.type === "brain" && "from here");
            return (
              <ListRow
                key={recordKey(record)}
                leading={<RecordTile icon={record.icon} />}
                title={<span className="line-clamp-2">{record.title}</span>}
                subtitle={[record.detail, origin].filter(Boolean).join(" · ")}
                href={record.href}
                chevron={id === null || !add}
                trailing={add && id !== null && <IconButton variant="plain" label={`Unlink ${record.title}`} onClick={() => remove({ ...link, id })} icon={<X aria-hidden strokeWidth={1.8} className="size-4.5" />} />}
              />
            );
          })}
          {add && <ListRow leading={<span className="grid size-10 place-items-center"><Plus aria-hidden strokeWidth={2} className="size-5 text-accent" /></span>} title={<span className="text-accent">Link something</span>} onClick={() => setLinking(true)} />}
        </ListGroup>
      )}
      {source && !drafted && (
        <AskClaude label="Draft a lesson" queued={draft?.queued ?? false} closed={draft?.stopped?.by === "claude" ? draft.stopped.reason : null} job={draft ? { type: "draft_lesson", targetId: draft.id } : null} onAsk={() => queueLesson(source)} onCancel={() => cancelLesson(source)} />
      )}
      {add && <LinkSheet key={key} of={of} links={links} open={linking} onClose={() => setLinking(false)} />}
    </Section>
  );
}

/** One thing Claude suggests, with its reason and what can be done with it. */
function Suggestion({ icon, title, href, what, why, by, onKeep, onRemove }: Pick<RecordView, "icon"> & { title: string; href: string; /** What it is. */ what: string; why?: string | null; by: Writer; onKeep: () => void; onRemove: () => void }) {
  return (
    <ListRow
      leading={<RecordTile icon={icon} />}
      title={<span className="line-clamp-3">{title}</span>}
      subtitle={[what, why].filter(Boolean).join(" · ")}
      href={href}
      chevron={false}
      footer={<span className="flex flex-wrap items-center justify-between gap-x-2 pl-13"><Badge tone="good">{addedBy(by)}</Badge><KeepOrNot what={title} onKeep={onKeep} onRemove={onRemove} /></span>}
    />
  );
}

const TYPING_PAUSE_MS = 120;

/** One field over everything. A tap links, and another takes the link away again. */
function LinkSheet({ of, links, open, onClose }: { of: RecordRef; links: LinkView[]; open: boolean; onClose: () => void }) {
  const change = useChange();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<RecordView[] | null>(null);
  const { type, id } = of;
  const text = query.trim();
  const linked = new Map(links.filter((link) => !link.suggested).map((link) => [recordKey(link.record), link.id]));

  useEffect(() => {
    if (!open) return;
    let stale = false;
    const timer = setTimeout(async () => {
      const result = await findLinkable({ type, id }, text).catch(() => null);
      if (!stale && result?.ok) setFound(result.data);
    }, text === "" ? 0 : TYPING_PAUSE_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [open, type, id, text]);

  function toggle(record: RecordView) {
    const linkId = linked.get(recordKey(record));
    // What it came from stays.
    if (linkId === null) return;
    if (linkId === undefined) change(() => linkRecords(of, record), pressField);
    else change(() => setLink(linkId, "removed"));
  }

  return (
    <Sheet open={open} onClose={onClose} title="Link something" detent="large" primaryAction={{ label: "Done", onClick: onClose }}>
      <div className="flex flex-col gap-4">
        <div className="relative">
          <Search aria-hidden strokeWidth={1.8} className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-ink-3" />
          <input data-autofocus type="search" aria-label="Find something to link" autoComplete="off" maxLength={200} placeholder="A trade, a task, a person…" value={query} onChange={(event) => setQuery(event.target.value)} className={`${fieldClass} appearance-none pl-11 [&::-webkit-search-cancel-button]:hidden`} />
        </div>
        {found && found.length > 0 ? (
          <ul aria-label="Things to link" className="glass overflow-hidden rounded-panel py-1">
            {found.map((record) => {
              const on = linked.has(recordKey(record));
              return (
                <li key={recordKey(record)} className="border-t border-line first:border-t-0">
                  <button type="button" aria-pressed={on} onClick={() => toggle(record)} className="flex min-h-16 w-full items-center gap-3 px-(--row-x) py-2.5 text-left -outline-offset-2">
                    <RecordTile icon={record.icon} />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 font-medium wrap-anywhere">{record.title}</span>
                      <span className="text-small block text-ink-2">{record.detail}</span>
                    </span>
                    {on && <Badge tone="accent"><Check aria-hidden strokeWidth={3} className="size-3" />Linked</Badge>}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          found && text !== "" && <p className="px-1 py-6 text-center text-sm text-ink-2">Nothing matches. <Button variant="ghost" size="small" onClick={() => setQuery("")}>Clear</Button></p>
        )}
      </div>
    </Sheet>
  );
}
