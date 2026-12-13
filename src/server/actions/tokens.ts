"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/server/auth/session";
import { ServiceError } from "@/server/services/errors";
import * as tokens from "@/server/services/tokens";
import { fail, runService, type ActionResult } from "./result";

/** Returns the raw token, which can only be shown this once. */
export async function createToken(input: tokens.TokenInput): Promise<ActionResult<{ token: string }>> {
  await requireUser();
  try {
    const data = tokens.createToken(input);
    revalidatePath("/settings", "layout");
    return { ok: true, data };
  } catch (error) {
    if (error instanceof ServiceError) return fail(error.message);
    throw error;
  }
}

export async function revokeToken(tokenId: number): Promise<ActionResult> {
  return runService(() => tokens.revokeToken(tokenId));
}
