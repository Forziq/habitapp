"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { settings } from "@/db/schema";
import { requireUser } from "@/server/auth/session";
import { settingsFor } from "@/server/queries";
import { fail, type ActionResult } from "./result";
import { timeOfDay } from "./validation";

const settingsInput = z
  .object({
    dayEndHour: z.number().int().min(0).max(6),
    morningTime: timeOfDay,
    morningOn: z.boolean(),
    eveningTime: timeOfDay,
    eveningOn: z.boolean(),
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #007aff."),
  })
  .partial();

export type SettingsInput = z.input<typeof settingsInput>;

export async function updateSettings(input: SettingsInput): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = settingsInput.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  settingsFor(user.id);
  getDb().update(settings).set(parsed.data).where(eq(settings.userId, user.id)).run();
  revalidatePath("/", "layout");
  return { ok: true };
}
