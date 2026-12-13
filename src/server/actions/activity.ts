"use server";

import { z } from "zod";
import { requireUser } from "@/server/auth/session";
import { listActivity, type ActivityFilter, type ActivityPage } from "@/server/services/activity";

const filterInput = z.object({ tokenId: z.number().int().optional(), before: z.number().int().optional() });

/** Another page of the log. Reads only, so it doesn't refresh the screens. */
export async function loadActivity(filter: ActivityFilter): Promise<ActivityPage> {
  await requireUser();
  return listActivity(filterInput.parse(filter));
}
