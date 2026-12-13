"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { settings } from "@/db/schema";
import { requireUser } from "@/server/auth/session";
import { calendarFeedUrl, newCalendarToken } from "@/server/calendar";
import { settingsFor } from "@/server/services/settings";
import type { ActionResult } from "./result";

/** Creates the feed link, or replaces it (the old link stops working). */
export async function regenerateCalendarLink(): Promise<ActionResult<{ url: string }>> {
  const user = await requireUser();
  settingsFor(user.id);
  const token = newCalendarToken();
  getDb().update(settings).set({ calendarToken: token }).where(eq(settings.userId, user.id)).run();
  revalidatePath("/settings", "layout");
  return { ok: true, data: { url: calendarFeedUrl(token) } };
}
