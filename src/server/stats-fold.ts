import { cookies } from "next/headers";
import { env } from "@/server/env";

const COOKIE = "habit_stats";
const YEAR_SECONDS = 365 * 86_400;

/** Whether the Trading tab's stats are open on this device. They are until they're folded once. */
export async function statsOpen(): Promise<boolean> {
  return (await cookies()).get(COOKIE)?.value !== "folded";
}

/** A cookie, not a setting: the phone can have them folded and the desktop open. */
export async function keepStatsOpen(open: boolean): Promise<void> {
  (await cookies()).set(COOKIE, open ? "open" : "folded", { httpOnly: true, secure: env.isProduction, sameSite: "lax", path: "/", maxAge: YEAR_SECONDS });
}
