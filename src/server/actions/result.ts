import { revalidatePath } from "next/cache";
import { requireUser, type CurrentUser } from "@/server/auth/session";
import { ServiceError } from "@/server/services/errors";

export type ActionResult<T = undefined> =
  | ({ ok: true } & ([T] extends [undefined] ? object : { data: T }))
  | { ok: false; error: string };

export function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

type Outcome<T> = { ok: true; data: T } | { ok: false; error: string };

/** Runs a service for the signed-in user and returns its output. Service errors become a result. */
export async function askService<T>(service: (user: CurrentUser) => T | Promise<T>): Promise<Outcome<T>> {
  const user = await requireUser();
  try {
    return { ok: true, data: await service(user) };
  } catch (error) {
    if (error instanceof ServiceError) return fail(error.message);
    throw error;
  }
}

/** The same for a service that changes something: refreshes the screens too. */
export async function runServiceFor<T>(service: (user: CurrentUser) => T | Promise<T>): Promise<Outcome<T>> {
  const result = await askService(service);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

/** The same for services whose output the screens don't need. */
export async function runService(service: (user: CurrentUser) => unknown): Promise<ActionResult> {
  const result = await runServiceFor(service);
  return result.ok ? { ok: true } : result;
}
