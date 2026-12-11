"use server";

import { revalidatePath } from "next/cache";
import { and, eq, max } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { habitLogs, habits } from "@/db/schema";
import { getAppContext } from "@/server/queries";
import { fail, type ActionResult } from "./result";
import { calendarDate, id, idList, timeOfDay } from "./validation";

const habitInput = z
  .object({
    name: z.string().trim().min(1, "Give the habit a name.").max(60),
    emoji: z.string().trim().max(16).default(""),
    type: z.enum(["check", "count"]),
    target: z.number().int().min(1).max(10_000).default(1),
    unit: z.string().trim().max(20).nullable().default(null),
    schedule: z.enum(["daily", "weekdays"]),
    weekdays: z.number().int().min(0).max(127).default(127),
    reminderTime: timeOfDay.nullable().default(null),
  })
  .refine((h) => h.schedule === "daily" || h.weekdays > 0, {
    message: "Pick at least one day.",
  })
  .transform((h) =>
    h.type === "check" ? { ...h, target: 1, unit: null } : { ...h, unit: h.unit || null },
  );

export type HabitInput = z.input<typeof habitInput>;

function done(): void {
  revalidatePath("/", "layout");
}

export async function createHabit(input: HabitInput): Promise<ActionResult<{ id: number }>> {
  await getAppContext();
  const parsed = habitInput.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const db = getDb();
  const last = db.select({ value: max(habits.sortOrder) }).from(habits).get()?.value ?? -1;
  const row = db
    .insert(habits)
    .values({ ...parsed.data, sortOrder: last + 1 })
    .returning({ id: habits.id })
    .get();
  done();
  return { ok: true, data: { id: row.id } };
}

export async function updateHabit(habitId: number, input: HabitInput): Promise<ActionResult> {
  await getAppContext();
  const parsed = habitInput.safeParse(input);
  if (!parsed.success || !id.safeParse(habitId).success) {
    return fail(parsed.error?.issues[0].message ?? "Unknown habit.");
  }
  getDb().update(habits).set(parsed.data).where(eq(habits.id, habitId)).run();
  done();
  return { ok: true };
}

export async function setHabitArchived(habitId: number, archived: boolean): Promise<ActionResult> {
  await getAppContext();
  getDb()
    .update(habits)
    .set({ archivedAt: archived ? new Date() : null })
    .where(eq(habits.id, habitId))
    .run();
  done();
  return { ok: true };
}

export async function deleteHabit(habitId: number): Promise<ActionResult> {
  await getAppContext();
  getDb().delete(habits).where(eq(habits.id, habitId)).run();
  done();
  return { ok: true };
}

export async function reorderHabits(ids: number[]): Promise<ActionResult> {
  await getAppContext();
  const parsed = idList.safeParse(ids);
  if (!parsed.success) return fail("Invalid order.");
  const db = getDb();
  db.transaction((tx) => {
    parsed.data.forEach((habitId, index) => {
      tx.update(habits).set({ sortOrder: index }).where(eq(habits.id, habitId)).run();
    });
  });
  done();
  return { ok: true };
}

/** Sets the logged value for a day. 0 clears it. Future days are refused. */
export async function setHabitLog(
  habitId: number,
  date: string,
  value: number,
): Promise<ActionResult> {
  const { today } = await getAppContext();
  if (!calendarDate.safeParse(date).success || date > today) return fail("You can't log that day.");
  if (!Number.isInteger(value) || value < 0 || value > 100_000) return fail("Invalid value.");

  const db = getDb();
  const habit = db.select({ id: habits.id }).from(habits).where(eq(habits.id, habitId)).get();
  if (!habit) return fail("Unknown habit.");

  if (value === 0) {
    db.delete(habitLogs)
      .where(and(eq(habitLogs.habitId, habitId), eq(habitLogs.date, date)))
      .run();
  } else {
    db.insert(habitLogs)
      .values({ habitId, date, value })
      .onConflictDoUpdate({ target: [habitLogs.habitId, habitLogs.date], set: { value } })
      .run();
  }
  done();
  return { ok: true };
}
