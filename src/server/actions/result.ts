import { revalidatePath } from "next/cache";
import { requireUser, type CurrentUser } from "@/server/auth/session";
import { ServiceError } from "@/server/services/errors";

export type ActionResult<T = undefined> =
  | ({ ok: true } & (T extends undefined ? object : { data: T }))
  | { ok: false; error: string };

export function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

/** Runs a service for the signed-in user and refreshes the screens. Service errors become a result. */
export async function runService(service: (user: CurrentUser) => void): Promise<ActionResult> {
  const user = await requireUser();
  try {
    service(user);
  } catch (error) {
    if (error instanceof ServiceError) return fail(error.message);
    throw error;
  }
  revalidatePath("/", "layout");
  return { ok: true };
}
