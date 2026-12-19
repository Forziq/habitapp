"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useState, type CSSProperties } from "react";
import { Button } from "@/components/Button";
import { Card, SectionLabel, StatCard } from "@/components/Card";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { DeleteHabitSheet } from "@/components/DeleteHabitSheet";
import { EmptyState } from "@/components/EmptyState";
import { Field, FieldError } from "@/components/Field";
import { Figure, FigureUnit } from "@/components/Figure";
import { EditHabitSheet } from "@/components/HabitForm";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Menu } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { dayMonth, instantParts, shortDate } from "@/lib/dates";
import { NOTE_MAX_LENGTH } from "@/lib/habits";
import { deleteSlip, logSlip, setHabitArchived } from "@/server/actions/habits";
import type { HabitHistory } from "@/server/services/habit-stats";
import type { SlipItem } from "@/server/services/habits";

const CHART_HEIGHT = 120;
const SLIP_FORM = "slip-form";

/** A quit habit: days since the last slip, the best run, slips by week, and the latest slips. */
export function QuitDetailView({ today, since, habit, slips, slipWeeks }: { today: string } & HabitHistory) {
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
  const most = Math.max(1, ...slipWeeks.map((week) => week.slips));

  return (
    <div className="space-y-4 desk:space-y-4.5">
      <PageHeader
        title={habit.name}
        emoji={habit.emoji}
        back={{ href: "/habits", label: "Habits" }}
        subtitle={<>{habit.archived && "Archived · "}Quit · since {dayMonth(since)}</>}
        actions={
          <>
            <Button variant="quiet" onClick={() => setEditing(true)}>Edit</Button>
            <Menu
              label="More actions"
              items={[
                { label: archiveLabel, onSelect: () => setArchived(!habit.archived) },
                { label: "Delete", tone: "danger", onSelect: () => setDeleting(true) },
              ]}
            />
          </>
        }
        desktopActions={
          <>
            <Button variant="quiet" onClick={() => setEditing(true)}>Edit</Button>
            <Button variant="quiet" onClick={() => setArchived(!habit.archived)}>{archiveLabel}</Button>
            <Button variant="danger" onClick={() => setDeleting(true)}>Delete</Button>
          </>
        }
      />

      <div className="space-y-4 desk:grid desk:grid-cols-[minmax(0,1fr)_300px] desk:items-start desk:gap-4 desk:space-y-0">
        <div className="space-y-4">
          <Card index={0} as="section" aria-label="Since the last slip" className="p-4 desk:p-5">
            <h2 className="text-label text-ink-3">{habit.slips === 0 ? "Days without a slip" : "Days since the last slip"}</h2>
            <p className="figure-xl mt-2">
              <Figure value={habit.currentStreak} />
              <FigureUnit className="text-lg">{` ${days(habit.currentStreak)}`}</FigureUnit>
            </p>
            <p className="text-small mt-1.5 text-ink-2">
              {habit.lastSlipDate ? `Last slip: ${habit.lastSlipDate === today ? "today" : shortDate(habit.lastSlipDate)}` : "No slips logged."}
            </p>
            <Button onClick={() => setSlipping(true)} className="mt-4 w-full desk:w-auto">Log a slip</Button>
          </Card>

          <div className="grid grid-cols-2 gap-3">
            <StatCard size="md" index={1} label="Best run">
              <Figure value={habit.bestStreak} />
              <FigureUnit className="text-base">{` ${days(habit.bestStreak)}`}</FigureUnit>
            </StatCard>
            <StatCard size="md" index={2} label="Slips">
              <Figure value={habit.slips} />
            </StatCard>
          </div>

          <Card index={3} as="section" aria-labelledby="slips-chart-heading" className="p-4">
            <h2 id="slips-chart-heading" className="text-head">Slips a week</h2>
            <div
              role="img"
              aria-label={`Slips in each of the last 12 weeks: ${slipWeeks.map((week) => week.slips).join(", ")}, this week last.`}
              className="mt-4 flex items-end gap-1.5 border-b border-line"
              style={{ height: CHART_HEIGHT }}
            >
              {slipWeeks.map((week, index) => (
                <div
                  key={week.from}
                  title={`Week of ${dayMonth(week.from)} · ${week.slips} ${week.slips === 1 ? "slip" : "slips"}`}
                  style={{ height: week.slips === 0 ? 2 : (week.slips / most) * CHART_HEIGHT, "--i": index } as CSSProperties}
                  className={`bar-y min-w-0 flex-1 origin-bottom rounded-t-[3px] ${week.slips === 0 ? "bg-track" : "bg-accent-ring"}`}
                />
              ))}
            </div>
            <div aria-hidden className="text-tick mt-1.5 flex justify-between text-ink-3">
              <span>{dayMonth(slipWeeks[0].from)}</span>
              <span>This week</span>
            </div>
          </Card>
        </div>

        <section aria-labelledby="slips-heading" className="space-y-2">
          <SectionLabel id="slips-heading">Latest slips</SectionLabel>
          {slips.length === 0 ? (
            <EmptyState title="No slips" message="When one happens, log it here; the count starts again." />
          ) : (
            <ListGroup label="Latest slips">
              {slips.map((slip, index) => {
                const { time } = instantParts(slip.at);
                return (
                  <ListRow
                    key={slip.id}
                    index={index}
                    title={<span className="mono">{`${dayMonth(slip.date)} · ${time}`}</span>}
                    subtitle={slip.note || undefined}
                    trailing={<IconButton variant="plain" label={`Remove the slip of ${dayMonth(slip.date)}`} onClick={() => setRemoving(slip)} icon={<Trash2 aria-hidden strokeWidth={1.75} className="size-5" />} />}
                  />
                );
              })}
            </ListGroup>
          )}
        </section>
      </div>

      <SlipSheet open={slipping} habitId={habit.id} name={habit.name} onClose={() => setSlipping(false)} />
      <EditHabitSheet open={editing} habit={habit} onClose={() => setEditing(false)} />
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
    <Sheet open={open} onClose={onClose} title="Log a slip" primaryAction={{ label: "Log slip", form: SLIP_FORM }}>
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
    <form id={SLIP_FORM} onSubmit={submit} className="space-y-3.5">
      <Field id="slip-at" label="When" type="datetime-local" figure required max={localNow()} value={at} onChange={(e) => setAt(e.target.value)} />
      <Field id="slip-note" label="Note" maxLength={NOTE_MAX_LENGTH} autoComplete="off" placeholder="Optional, such as what led to it" value={note} onChange={(e) => setNote(e.target.value)} />
      <p className="text-small text-ink-2">It happens. The count starts again; your best run stays.</p>
      {error && <FieldError>{error}</FieldError>}
    </form>
  );
}
