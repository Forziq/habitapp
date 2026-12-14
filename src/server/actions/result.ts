import { revalidatePath } from "next/cache";
import { requireUser, type CurrentUser } from "@/server/auth/session";
import { ServiceError } from "@/server/services/errors";

export type ActionResult<T = undefined> =
  | ({ ok: true } & (T extends undefined ? object : { data: T }))
  | { ok: false; error: string };

export function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

/** Runs a service for the signed-in user, refreshes the screens and returns its output. Service errors become a result. */
export async function runServiceFor<T>(service: (user: CurrentUser) => T | Promise<T>): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  const user = await requireUser();
  let data: T;
  try {
    data = await service(user);
  } catch (error) {
    if (error instanceof ServiceError) return fail(error.message);
    throw error;
  }
  revalidatePath("/", "layout");
  return { ok: true, data };
}

/** The same for services whose output the screens don't need. */
export async function runService(service: (user: CurrentUser) => unknown): Promise<ActionResult> {
  const result = await runServiceFor(service);
  return result.ok ? { ok: true } : result;
}
