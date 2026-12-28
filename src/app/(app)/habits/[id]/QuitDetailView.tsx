"use client";

import { Archive, ArchiveRestore, Pencil, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useState } from "react";
import { Button } from "@/components/Button";
import { Bars } from "@/components/Bars";
import { Card } from "@/components/Card";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { DeleteHabitSheet } from "@/components/DeleteHabitSheet";
import { Field, FieldError } from "@/components/Field";
import { EditHabitSheet } from "@/components/HabitForm";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Menu } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { Sheet } from "@/components/Sheet";
import { StatTile } from "@/components/StatTile";
import { useToast } from "@/components/Toast";
import { dayMonth, instantParts, shortDate } from "@/lib/dates";
import { NOTE_MAX_LENGTH, type LinkChoice } from "@/lib/habits";
import { deleteSlip, logSlip, setHabitArchived } from "@/server/actions/habits";
import type { HabitHistory } from "@/server/services/habit-stats";
import type { SlipItem } from "@/server/services/habits";

const SLIP_FORM = "slip-form";

/** A quit habit: days since the last slip, the best run, slips by week, and the latest slips. */
export function QuitDetailView({ today, linkable, since, habit, slips, slipWeeks }: { today: string; linkable: LinkChoice[] } & HabitHistory) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [slipping, setSlipping] = useState(false);
  const [removing, setRemoving] = useState<SlipItem | null>(null);
  const archiveLabel = habit.archived ? "Restore" : "Archive";

  function setArchived(archived: boolean) {
    startTransition(async () => {
      const result = await setHabitArchived(habit.id, archived);
      if (!result.ok) toast(result.error, { tone: "error" });
      else toast(`${habit.name} ${archived ? "archived" : "restored"}`, { action: { label: "Undo", onClick: () => setArchived(!archived) } });
    });
  }

  function remove(slip: SlipItem) {
    setRemoving(null);
    startTransition(async () => {
      const result = await deleteSlip(slip.id);
      toast(result.ok ? "Slip removed" : result.error, result.ok ? {} : { tone: "error" });
    });
  }

  const days = (value: number) => (value === 1 ? "day" : "days");
  const month = today.slice(0, 7);
  const thisMonth = slips.filter((slip) => slip.date.startsWith(month)).length;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={habit.emoji ? `${habit.emoji} ${habit.name}` : habit.name}
        back={{ href: "/habits", label: "Habits" }}
        subtitle={<>{habit.archived && "Archived · "}Quit · since {dayMonth(since)}</>}
        actions={
          <>
            <IconButton label="Edit" onClick={() => setEditing(true)} icon={<Pencil aria-hidden strokeWidth={1.8} className="size-4.5" />} />
            <Menu
              label="More actions"
              items={[
                { label: archiveLabel, icon: habit.archived ? ArchiveRestore : Archive, onSelect: () => setArchived(!habit.archived) },
                { label: "Delete", icon: Trash2, tone: "danger", onSelect: () => setDeleting(true) },
              ]}
            />
          </>
        }
      />

      <div className="flex flex-col gap-6 desk:grid desk:grid-cols-2 desk:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          <Card as="section" hero aria-label="Since the last slip" className="flex flex-col gap-4 p-5 desk:p-8">
            <p className="flex items-end gap-4">
              <span className="mono text-[5.25rem] font-medium leading-none">{habit.currentStreak}</span>
              <span className="pb-2 text-lg font-medium leading-6">{habit.slips === 0 ? <>{days(habit.currentStreak)} without<br />a slip</> : <>{days(habit.currentStreak)} since<br />the last slip</>}</span>
            </p>
            <Button variant="quiet" onClick={() => setSlipping(true)}>Log a slip</Button>
          </Card>
          <div className="grid grid-cols-3 gap-3">
            <StatTile label="Best run" note={days(habit.bestStreak)}>{habit.bestStreak}</StatTile>
            <StatTile label="Slips" note="in total">{habit.slips}</StatTile>
            <StatTile label={`In ${dayMonth(today).split(" ")[1]}`} note={thisMonth === 1 ? "slip" : "slips"}>{thisMonth}</StatTile>
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <Section label="Slips by week">
            <Card className="p-5">
              <Bars
                height={84}
                label={`Slips in each of the last 12 weeks: ${slipWeeks.map((week) => week.slips).join(", ")}, this week last.`}
                bars={slipWeeks.map((week, index) => ({ key: week.from, value: week.slips, labelled: true, tick: index % 3 === 0 ? dayMonth(week.from) : "", title: `Week of ${dayMonth(week.from)} · ${week.slips} ${week.slips === 1 ? "slip" : "slips"}` }))}
              />
            </Card>
          </Section>
          <Section label="Latest slips">
            {slips.length === 0 ? (
              <p className="glass rounded-panel p-5 text-sm text-ink-2">None. When one happens, log it and the count starts again.</p>
            ) : (
              <ListGroup label="Latest slips">
                {slips.map((slip) => (
                  <ListRow
                    key={slip.id}
                    title={<>{shortDate(slip.date)} <span className="mono text-small font-normal text-ink-2">{instantParts(slip.at).time}</span></>}
                    subtitle={slip.note || "No note"}
                    trailing={<IconButton label={`Remove the slip of ${dayMonth(slip.date)}`} onClick={() => setRemoving(slip)} icon={<Trash2 aria-hidden strokeWidth={1.8} className="size-4.5" />} />}
                  />
                ))}
              </ListGroup>
            )}
          </Section>
        </div>
      </div>

      <SlipSheet open={slipping} habitId={habit.id} name={habit.name} onClose={() => setSlipping(false)} />
      <EditHabitSheet open={editing} habit={habit} linkable={linkable} onClose={() => setEditing(false)} />
      <ConfirmSheet
        open={removing !== null}
        title={removing ? `Remove the slip of ${dayMonth(removing.date)}?` : ""}
        message="Only for a slip logged by mistake. This can't be undone."
        confirmLabel="Remove slip"
        onConfirm={() => removing && remove(removing)}
        onCancel={() => setRemoving(null)}
      />
      <DeleteHabitSheet
        habit={deleting ? { id: habit.id, name: habit.name, loggedDays: habit.slips } : null}
        onClose={() => setDeleting(false)}
        onArchive={habit.archived ? undefined : () => setArchived(true)}
        onDeleted={() => router.push("/habits")}
      />
    </div>
  );
}

/** "2026-12-16T21:40", the device's clock, for a datetime-local field. */
function localNow(): string {
  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  return now.toISOString().slice(0, 16);
}

function SlipSheet({ open, habitId, name, onClose }: { open: boolean; habitId: number; name: string; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Log a slip" intro="It happens. Your best run stays." primaryAction={{ label: "Log it", form: SLIP_FORM }}>
      {open && <SlipForm habitId={habitId} name={name} onDone={onClose} />}
    </Sheet>
  );
}

function SlipForm({ habitId, name, onDone }: { habitId: number; name: string; onDone: () => void }) {
  const toast = useToast();
  const [at, setAt] = useState(localNow);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const result = await logSlip(habitId, { at: new Date(at).toISOString(), note });
    if (!result.ok) return setError(result.error);
    onDone();
    toast(`Slip logged for ${name}`);
  }

  return (
    <form id={SLIP_FORM} onSubmit={submit} className="flex flex-col gap-4">
      <Field id="slip-at" label="When" type="datetime-local" figure required max={localNow()} value={at} onChange={(e) => setAt(e.target.value)} />
      <Field id="slip-note" label="What was going on?" maxLength={NOTE_MAX_LENGTH} autoComplete="off" placeholder="Optional, one line" value={note} onChange={(e) => setNote(e.target.value)} />
      {error && <FieldError>{error}</FieldError>}
    </form>
  );
}
