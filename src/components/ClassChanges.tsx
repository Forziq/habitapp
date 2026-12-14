"use client";

import { CalendarSync, Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { ChangeLine } from "@/lib/class-changes";
import { KIND_LABELS } from "@/lib/classes";
import { answerClassChanges } from "@/server/actions/class-link";
import type { ClassChange } from "@/server/services/class-changes";
import { Badge } from "./Badge";
import { Button } from "./Button";
import { ListGroup, ListRow } from "./ListGroup";
import { Details, ToneBar } from "./ScheduleRow";
import { Sheet } from "./Sheet";
import { useToast } from "./Toast";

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

/** Opens the changes that were put off. */
export function ClassChangesRow() {
  const { count, review } = useClassChanges();
  if (count === 0) return null;
  return (
    <ListGroup label="Timetable changes">
      <ListRow
        onClick={review}
        disclosure
        leading={<CalendarSync aria-hidden strokeWidth={1.75} className="size-5 text-accent-text" />}
        title={<span className="font-medium">{changeCount(count)} to review</span>}
        subtitle="From your timetable link"
      />
    </ListGroup>
  );
}

function Side({ name, value, label, lines, badge, chosen, onChoose }: { name: string; value: Choice; label: string; lines: ChangeLine[]; badge?: string; chosen: boolean; onChoose: () => void }) {
  return (
    <label
      className={`relative flex min-h-11 min-w-0 cursor-pointer flex-col gap-2 rounded-control border p-3 transition-colors duration-fast has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent ${
        chosen ? "border-accent bg-accent-soft ring-1 ring-accent" : "border-line-strong bg-surface hover:bg-raised"
      }`}
    >
      <span className="flex min-h-5 items-center justify-between gap-2">
        <span className="text-control font-semibold">{label}</span>
        <input type="radio" name={name} value={value} checked={chosen} onChange={onChoose} className="sr-only" />
        <span aria-hidden className={`flex size-5 shrink-0 items-center justify-center rounded-full border ${chosen ? "border-accent bg-accent text-on-accent" : "border-line-strong"}`}>
          {chosen && <Check strokeWidth={3} className="size-3" />}
        </span>
      </span>
      {lines.map((line) => (
        <span key={`${line.label} ${line.text}`} className="block min-w-0">
          {line.label && <span className={`text-small block ${chosen ? "text-ink-2" : "text-ink-3"}`}>{line.label}</span>}
          <span className="text-small block break-words font-medium tabular-nums text-ink">{unbroken(line.text)}</span>
        </span>
      ))}
      {badge && <span><Badge tone="warn">{badge}</Badge></span>}
    </label>
  );
}

function ChangeCard({ change, choice, onChoose }: { change: ClassChange; choice: Choice | undefined; onChoose: (choice: Choice) => void }) {
  const { id, title, moduleCode, kind, colour, status, scope, current, next } = change;
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 flex w-full items-center gap-3">
        <ToneBar tone={colour} />
        <span className="min-w-0">
          <span className="text-control block break-words font-semibold">{title}</span>
          <span className="text-small block text-ink-2"><Details parts={[moduleCode, kind === "other" ? "" : KIND_LABELS[kind], scope]} /></span>
        </span>
      </legend>
      <div className="grid grid-cols-2 gap-2.5">
        <Side name={id} value="current" label="Current" lines={current} badge={status === "waiting" ? "You edited this" : undefined} chosen={choice === "current"} onChoose={() => onChoose("current")} />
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
    <Sheet open={open} onClose={onClose} title="Timetable changes" cancelLabel="Later" detent="large" primaryAction={{ label: "Save", desktopLabel: "Save choices", form: FORM_ID, disabled: saving || left > 0 }}>
      <form id={FORM_ID} onSubmit={save} className="space-y-5">
        <div className="space-y-1">
          <p className="text-small text-ink-2">
            Your timetable link made {changeCount(changes.length)}. Choose what to keep. New versions show in your timetable already, except where you had edited the class.
          </p>
          <div className="flex min-h-11 items-center justify-between gap-3">
            <p aria-live="polite" className="text-small font-medium text-ink">{left > 0 ? `${left} still to choose` : "All chosen"}</p>
            <Button variant="ghost" onClick={() => setPicked(Object.fromEntries(changes.map((change) => [change.id, "new"])))} className="-mr-2">Use all new</Button>
          </div>
        </div>
        {changes.map((change) => (
          <ChangeCard key={change.id} change={change} choice={choiceOf(change)} onChoose={(choice) => setPicked((all) => ({ ...all, [change.id]: choice }))} />
        ))}
      </form>
    </Sheet>
  );
}
