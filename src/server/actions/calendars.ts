"use server";

import * as calendars from "@/server/services/calendars";
import { runService, runServiceFor, type ActionResult } from "./result";

/** Reads the calendar first, so a wrong link is refused straight away. */
export async function connectCalendar(input: calendars.CalendarInput): Promise<ActionResult> {
  return runService(() => calendars.connectCalendar(input));
}

/** Returns why it didn't work, or null. */
export async function refreshCalendar(calendarId: number): Promise<ActionResult<{ error: string | null }>> {
  return runServiceFor(async () => ({ error: (await calendars.refreshCalendar(calendarId)).error }));
}

export async function updateCalendar(calendarId: number, patch: calendars.CalendarPatch): Promise<ActionResult> {
  return runService(() => calendars.updateCalendar(calendarId, patch));
}

export async function removeCalendar(calendarId: number): Promise<ActionResult> {
  return runService(() => calendars.removeCalendar(calendarId));
}
