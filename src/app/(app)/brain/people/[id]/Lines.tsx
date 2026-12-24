"use client";

import { Plus, Trash2 } from "lucide-react";
import { startTransition, useOptimistic, useState, type FocusEvent, type FormEvent, type KeyboardEvent } from "react";
import { IconButton } from "@/components/IconButton";
import { ListGroup } from "@/components/ListGroup";
import { pressField } from "@/components/shell/press";
import { TickMark } from "@/components/Tick";
import { useToast } from "@/components/Toast";
import { dayMonth } from "@/lib/dates";
import { FACT_MAX } from "@/lib/people";
import { addPersonLine, deletePersonLine, restorePersonLine, setGiftGiven, updatePersonLine } from "@/server/actions/people";
import type { ActionResult } from "@/server/actions/result";
import type { GiftIdea, LineKind, PersonLine } from "@/server/services/people";

const WORDS = {
  fact: { label: "Facts", add: "Add a fact", deleted: "Fact deleted" },
  gift: { label: "Gift ideas", add: "Add a gift idea", deleted: "Gift idea deleted" },
} satisfies Record<LineKind, object>;

type Line = PersonLine & Partial<Pick<GiftIdea, "givenOn">>;
const INPUT = "min-h-11 w-full min-w-0 flex-1 appearance-none bg-transparent text-body outline-hidden placeholder:text-ink-2";
/** The whole row shows where the typing goes. */
const TYPING = "has-[input:focus]:outline-2 has-[input:focus]:-outline-offset-2 has-[input:focus]:outline-accent";

/** Facts or gift ideas, a line each. A tap changes one; the last row adds another and stays ready for the next. */
export function Lines({ kind, personId, lines, focus }: { kind: LineKind; personId: number; lines: Line[]; /** Start in the empty row. */ focus?: boolean }) {
  const toast = useToast();
  const words = WORDS[kind];
  const [shown, show] = useOptimistic(lines);
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<number | null>(null);

  function save(next: Line[], change: () => Promise<ActionResult>, after?: (saved: boolean) => void) {
    startTransition(async () => {
      show(next);
      const result = await change().catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Try again." }));
      if (!result.ok) toast(result.error, { tone: "error" });
      after?.(result.ok);
    });
  }

  function add(event: FormEvent) {
    event.preventDefault();
    const value = text.trim();
    if (!value) return;
    setText("");
    pressField();
    // Below the ones there; given gifts are last. If it isn't saved, the words come back.
    const given = shown.findIndex((line) => line.givenOn);
    const at = given === -1 ? shown.length : given;
    save([...shown.slice(0, at), { id: -Date.now(), text: value, givenOn: null }, ...shown.slice(at)], () => addPersonLine(kind, personId, value), (saved) => !saved && setText((now) => now || value));
  }

  function change(line: Line, value: string) {
    setEditing(null);
    const next = value.trim();
    if (next && next !== line.text) save(shown.map((one) => (one.id === line.id ? { ...one, text: next } : one)), () => updatePersonLine(kind, line.id, next));
  }

  function remove(line: Line) {
    setEditing(null);
    save(shown.filter((one) => one.id !== line.id), () => deletePersonLine(kind, line.id), (deleted) => {
      if (!deleted) return;
      toast(words.deleted, { action: { label: "Undo", onClick: () => void restorePersonLine(kind, line.id).then((undone) => !undone.ok && toast(undone.error, { tone: "error" })) } });
    });
  }

  function give(line: Line) {
    const given = !line.givenOn;
    if (given) pressField();
    save(shown.map((one) => (one.id === line.id ? { ...one, givenOn: given ? "now" : null } : one)), () => setGiftGiven(line.id, given));
  }

  return (
    <ListGroup label={words.label}>
      {shown.map((line) => (
        <li key={line.id} className="border-t border-line first:border-t-0">
          {editing === line.id ? (
            <EditLine line={line} onSave={(value) => change(line, value)} onDelete={() => remove(line)} onCancel={() => setEditing(null)} />
          ) : (
            <div className="flex items-center pl-(--row-x)">
              {kind === "gift" && (
                <button type="button" aria-pressed={Boolean(line.givenOn)} aria-label={`${line.givenOn ? "Not given" : "Given"}: ${line.text}`} onClick={() => give(line)} disabled={line.id < 0} className="-ml-2.5 mr-1 grid size-11 shrink-0 place-items-center rounded-full">
                  <TickMark done={Boolean(line.givenOn)} />
                </button>
              )}
              <button type="button" disabled={line.id < 0} onClick={() => setEditing(line.id)} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2 pr-(--row-x) text-left -outline-offset-2">
                <span className={`min-w-0 flex-1 font-medium wrap-anywhere ${line.givenOn ? "text-ink-3 line-through" : ""}`}><span className="sr-only">Change </span>{line.text}</span>
                {line.givenOn && line.givenOn !== "now" && <span className="text-small shrink-0 text-ink-2">given {dayMonth(line.givenOn)}</span>}
              </button>
            </div>
          )}
        </li>
      ))}
      <li className="border-t border-line first:border-t-0">
        <form onSubmit={add} className={`flex min-h-14 items-center gap-3 px-(--row-x) ${TYPING}`}>
          <Plus aria-hidden strokeWidth={2} className="size-5 shrink-0 text-accent" />
          <input aria-label={words.add} placeholder={words.add} autoFocus={focus} autoComplete="off" enterKeyHint="done" maxLength={FACT_MAX} value={text} onChange={(event) => setText(event.target.value)} className={INPUT} />
          {text.trim() && <button type="submit" className="min-h-11 shrink-0 rounded-field px-2 text-sm font-medium text-accent">Add</button>}
        </form>
      </li>
    </ListGroup>
  );
}

/** Enter or leaving the row saves, Esc leaves it as it was. */
function EditLine({ line, onSave, onDelete, onCancel }: { line: Line; onSave: (text: string) => void; onDelete: () => void; onCancel: () => void }) {
  const [text, setText] = useState(line.text);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSave(text);
      }}
      onBlur={(event: FocusEvent<HTMLFormElement>) => !event.currentTarget.contains(event.relatedTarget) && onSave(text)}
      onKeyDown={(event: KeyboardEvent) => event.key === "Escape" && onCancel()}
      className={`flex min-h-14 items-center gap-2 pl-(--row-x) pr-2 ${TYPING}`}
    >
      <input aria-label={`Change “${line.text}”`} autoFocus autoComplete="off" enterKeyHint="done" maxLength={FACT_MAX} value={text} onChange={(event) => setText(event.target.value)} className={INPUT} />
      <IconButton variant="plain" label="Delete" onClick={onDelete} icon={<Trash2 aria-hidden strokeWidth={1.8} className="size-4.5" />} />
    </form>
  );
}
