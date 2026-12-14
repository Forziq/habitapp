"use server";

import { z } from "zod";
import { requireUser } from "@/server/auth/session";
import { approve, readAuthorizeRequest, refuse } from "@/server/services/oauth";
import { fail, type ActionResult } from "./result";

const consent = z.object({
  params: z.record(z.string(), z.string()),
  answer: z.enum(["read", "write", "refuse"]),
});

/** Returns the address that takes the user back to the app with the answer. */
export async function answerConsent(input: z.input<typeof consent>): Promise<ActionResult<string>> {
  await requireUser();
  const parsed = consent.safeParse(input);
  if (!parsed.success) return fail("Something went wrong. Start again from the app.");
  // Checked again from scratch: what the page was given could have been changed on the way back.
  const result = await readAuthorizeRequest(parsed.data.params);
  if ("refused" in result) return fail(result.refused);
  if ("redirect" in result) return { ok: true, data: result.redirect };
  const { answer } = parsed.data;
  return { ok: true, data: answer === "refuse" ? refuse(result.request) : approve(result.request, answer) };
}
