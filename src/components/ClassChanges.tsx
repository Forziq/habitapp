"use client";

import { CalendarSync, ChevronRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { ChangeLine } from "@/lib/class-changes";
import { KIND_LABELS } from "@/lib/classes";
import { answerClassChanges } from "@/server/actions/class-link";
import type { ClassChange } from "@/server/services/class-changes";
import { Badge } from "./Badge";
import { Button } from "./Button";
import { Details } from "./ScheduleRow";
import { Sheet } from "./Sheet";
import { useToast } from "./Toast";
import { ToneSquare } from "./TonePicker";

/** Coming back after this long counts as opening the app again. */
const AWAY_MS = 30 * 60_000;
/** When the app was last in use, so a reload doesn't ask again what was put off. */
const LAST_USED = "timetable-last-used";
/** A sheet or a field in use comes first; then this is how soon it's tried again. */
const RETRY_MS = 3000;
/** Lets the page settle before something opens on top of it. */
const SETTLE_MS = 600;

type Choice = "current" | "new";
const FORM_ID = "class-changes-form";

const Context = createContext<{ count: number; review: () => void }>({ count: 0, review: () => {} });

/** The number of timetable changes to review, and a way to open them. */
export const useClassChanges = () => useContext(Context);

const inUse = () => document.querySelector("dialog[open]") !== null || (document.activeElement?.matches("input, textarea, select, [contenteditable]") ?? false);

/** Keeps "15:00–17:00" and "24 Dec" on one line each. */
const unbroken = (text: string) => text.replace(/(\d)–(?=\d)/g, "$1\u2060–\u2060").replace(/(\d) (?=[A-Z][a-z]{2}\b)/g, "$1\u00a0");

const changeCount = (count: number) => `${count} ${count === 1 ? "change" : "changes"}`;

/** Holds what the timetable link changed, and shows it once each time the app is opened. */
export function ClassChangesProvider({ changes, children }: { changes: ClassChange[]; children: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const due = useRef(false);
  const count = changes.length;

  useEffect(() => {
    const justUsed = () => Date.now() - Number(sessionStorage.getItem(LAST_USED) ?? 0) < AWAY_MS;
    const markUsed = () => sessionStorage.setItem(LAST_USED, String(Date.now()));
    if (!justUsed()) due.current = true;
    markUsed();
    const onVisibility = () => {
      if (document.visibilityState === "visible" && !justUsed()) {
        due.current = true;
        // The page is as old as the last visit, and the link may have changed since.
        router.refresh();
      }
      markUsed();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [router]);

  // Runs again whenever the changes are fetched, so after coming back it sees the fresh ones.
  useEffect(() => {
    if (!due.current) return;
    let timer: ReturnType<typeof setTimeout>;
    const show = () => {
      if (inUse()) {
        timer = setTimeout(show, RETRY_MS);
        return;
      }
      due.current = false;
      if (count > 0) setOpen(true);
    };
    timer = setTimeout(show, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [changes, count]);

  return (
    <Context.Provider value={{ count, review: () => setOpen(true) }}>
      {children}
      <ReviewSheet open={open && count > 0} changes={changes} onClose={() => setOpen(false)} />
    </Context.Provider>
  );
}

/** On the timetable, while there is something to review. */
export function ClassChangesRow() {
  const { count, review } = useClassChanges();
  if (count === 0) return null;
  return (
    <button type="button" onClick={review} className="pressable flex min-h-14 items-center gap-3 rounded-row border border-hairline bg-warn-soft px-4 text-left ring-1 ring-(--outline)">
      <CalendarSync aria-hidden strokeWidth={1.8} className="size-5 shrink-0 text-warn" />
      <span className="flex-1 font-medium">{changeCount(count)} to review</span>
      <ChevronRight aria-hidden strokeWidth={1.8} className="size-4.5 text-ink-2" />
    </button>
  );
}

function Side({ name, value, label, lines, chosen, onChoose }: { name: string; value: Choice; label: string; lines: ChangeLine[]; chosen: boolean; onChoose: () => void }) {
  return (
    <label
      className={`flex min-h-11 min-w-0 cursor-pointer flex-col gap-1 rounded-[11px] border px-2 py-2 text-center transition-colors duration-fast has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent ${
        chosen ? "border-accent bg-accent-soft" : "border-transparent"
      }`}
    >
      <input type="radio" name={name} value={value} checked={chosen} onChange={onChoose} className="sr-only" />
      <span className="text-small text-ink-2">{label}</span>
      {lines.map((line) => (
        <span key={`${line.label} ${line.text}`} className="block min-w-0">
          {line.label && <span className="block text-xs text-ink-2">{line.label}</span>}
          <span className="block break-words text-sm font-medium tabular-nums">{unbroken(line.text)}</span>
        </span>
      ))}
    </label>
  );
}

function ChangeCard({ change, choice, onChoose }: { change: ClassChange; choice: Choice | undefined; onChoose: (choice: Choice) => void }) {
  const { id, title, moduleCode, kind, colour, status, scope, current, next } = change;
  return (
    <fieldset className="min-w-0 border-b border-line pb-5 last:border-b-0 last:pb-0">
      <legend className="mb-2.5 flex w-full items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="block break-words font-medium"><ToneSquare tone={colour} className="mr-2 size-2.5" />{title}</span>
          <span className="text-small block text-ink-2"><Details parts={[moduleCode, kind === "other" ? "" : KIND_LABELS[kind], scope]} /></span>
        </span>
        {status === "waiting" && <Badge>You edited this</Badge>}
      </legend>
      <div className="row grid grid-cols-2 rounded-button p-[3px]">
        <Side name={id} value="current" label="Current" lines={current} chosen={choice === "current"} onChoose={() => onChoose("current")} />
        <Side name={id} value="new" label="New" lines={next} chosen={choice === "new"} onChoose={() => onChoose("new")} />
      </div>
    </fieldset>
  );
}

function ReviewSheet({ open, changes, onClose }: { open: boolean; changes: ClassChange[]; onClose: () => void }) {
  const toast = useToast();
  const [picked, setPicked] = useState<Record<string, Choice>>({});
  const [saving, setSaving] = useState(false);
  // What's in the timetable already is the new version. Where the user has their own, only they can say.
  const choiceOf = (change: ClassChange) => picked[change.id] ?? (change.status === "applied" ? "new" : undefined);
  const left = changes.filter((change) => choiceOf(change) === undefined).length;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving || left > 0) return;
    setSaving(true);
    const result = await answerClassChanges(changes.map((change) => ({ id: change.id, choice: choiceOf(change)! })));
    setSaving(false);
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast("Timetable up to date");
    onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Timetable changes"
      heading={`${changeCount(changes.length)} to your timetable`}
      intro="From your timetable link"
      detent="large"
      primaryAction={{ label: saving ? "Saving…" : "Save choices", form: FORM_ID, working: saving, disabled: left > 0 }}
      secondaryAction={{ label: "Later", onClick: onClose }}
    >
      <form id={FORM_ID} onSubmit={save} className="flex flex-col gap-5">
        <div className="flex min-h-11 items-center justify-between gap-3">
          <Button variant="ghost" size="small" onClick={() => setPicked(Object.fromEntries(changes.map((change) => [change.id, "new"])))} className="-ml-3.5">Use all new</Button>
          <p aria-live="polite" className="text-small text-ink-2">{left > 0 ? `${left} still to choose` : "All chosen"}</p>
        </div>
        {changes.map((change) => (
          <ChangeCard key={change.id} change={change} choice={choiceOf(change)} onChoose={(choice) => setPicked((all) => ({ ...all, [change.id]: choice }))} />
        ))}
      </form>
    </Sheet>
  );
}
