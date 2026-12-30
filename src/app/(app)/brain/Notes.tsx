"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useOptimistic } from "react";
import { Badge } from "@/components/Badge";
import { BRAIN_ICONS } from "@/components/brain-icons";
import { Button } from "@/components/Button";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Section } from "@/components/Section";
import { pressField } from "@/components/shell/press";
import { ToneSquare } from "@/components/TonePicker";
import { addedBy, BRAIN_WORDS, brainHref } from "@/lib/brain";
import { dayMonth } from "@/lib/dates";
import { setStillTrue } from "@/server/actions/brain";
import type { BrainRow, Waiting } from "@/server/services/brain";
import { useChange } from "./Linked";

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

/** "Still true" on a lesson: it then stays away for longer before it comes round again. */
export function StillTrue({ id, stillTrue: saved, primary }: { id: number; stillTrue: boolean; primary?: boolean }) {
  const change = useChange();
  const [on, show] = useOptimistic(saved);
  return (
    <Button
      variant={primary && !on ? "primary" : "quiet"}
      size={primary ? "large" : "small"}
      aria-pressed={on}
      onClick={() => {
        if (!on) pressField();
        change(() => {
          show(!on);
          return setStillTrue(id, !on);
        });
      }}
    >
      {on && <Check aria-hidden strokeWidth={2.4} className="size-4.5 text-ok" />}
      Still true
    </Button>
  );
}

/** The lesson of the day, big. */
export function LessonCard({ lesson }: { lesson: BrainRow & { stillTrue: boolean } }) {
  return (
    <Section label="Worth remembering" node="filled">
      <div className="glass glass-strong flex flex-col gap-5 rounded-hero p-5 desk:gap-8 desk:p-8">
        <Link href={brainHref(lesson)} className="text-title rounded-field text-balance wrap-anywhere desk:text-[1.75rem] desk:leading-9">{lesson.text}</Link>
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-ink-2">Lesson · {dayMonth(lesson.date)}</span>
          <StillTrue id={lesson.id} stillTrue={lesson.stillTrue} />
        </div>
      </div>
    </Section>
  );
}

/** Drafts, and what else was suggested and not looked at yet. */
export function ToLookAt({ waiting }: { waiting: Waiting[] }) {
  if (waiting.length === 0) return null;
  return (
    <Section label="To look at" aside={<span className="mono">{waiting.length}</span>}>
      <ListGroup label="To look at">
        {waiting.map((item) => {
          const Icon = BRAIN_ICONS[item.kind];
          const what = item.draft ? "Draft to keep or remove" : [item.links > 0 && plural(item.links, "link"), item.tasks > 0 && plural(item.tasks, "task")].filter(Boolean).join(" and ") + " suggested";
          return <ListRow key={item.id} href={brainHref(item)} leading={<span className="grid size-10 place-items-center rounded-field bg-row text-ink-2"><Icon aria-hidden strokeWidth={1.8} className="size-5" /></span>} title={<span className="line-clamp-2">{item.text}</span>} subtitle={what} />;
        })}
      </ListGroup>
    </Section>
  );
}

/** One row of a shelf. named: says what it is, among others. */
export function NoteRow({ item, selected, named, keep = "" }: { /** What the address holds, e.g. the chosen category. */ keep?: string; item: Pick<BrainRow, "id" | "kind" | "text"> & Partial<BrainRow>; selected?: boolean; named?: boolean }) {
  const Icon = BRAIN_ICONS[item.kind];
  return (
    <ListRow
      href={`${brainHref(item)}${keep}`}
      chevron={false}
      selected={selected}
      leading={named && <span className="grid size-10 place-items-center rounded-field bg-row text-ink-2"><Icon aria-hidden strokeWidth={1.8} className="size-5" /></span>}
      title={<span className="line-clamp-3">{item.text}</span>}
      subtitle={named ? BRAIN_WORDS[item.kind].one : item.date && (item.category ? <span className="flex min-w-0 items-center gap-1.5">{dayMonth(item.date)} · <ToneSquare tone={item.category.tone} className="size-2" /><span className="truncate">{item.category.name}</span></span> : dayMonth(item.date))}
      after={item.done ? <Badge tone="good">Done</Badge> : item.writtenBy && <Badge tone="good">{addedBy(item.writtenBy)}</Badge>}
    />
  );
}
