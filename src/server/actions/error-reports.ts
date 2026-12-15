"use server";

import * as Sentry from "@sentry/nextjs";
import { requireUser } from "@/server/auth/session";
import { sentryDsn } from "@/lib/sentry";
import { fail, type ActionResult } from "./result";

/** Sends a test error from the server, to check that reports reach Sentry. */
export async function sendTestError(): Promise<ActionResult> {
  await requireUser();
  if (!sentryDsn) return fail("Error reports aren't set up on the server.");
  Sentry.captureException(new Error("Test error from the server"));
  if (!(await Sentry.flush(5000))) return fail("Sentry didn't answer. Try again in a minute.");
  return { ok: true };
}
