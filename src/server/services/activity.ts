import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { activityLog, apiTokens, type Activity } from "@/db/schema";

export type ActivityItem = {
  id: number;
  at: string;
  source: Activity["source"];
  tokenName: string;
  summary: string;
};

export type ActivityEntry = Pick<Activity, "source" | "tokenId" | "action" | "entity" | "entityId" | "summary">;

export function recordActivity(entry: ActivityEntry): void {
  getDb().insert(activityLog).values(entry).run();
}

/** Newest first. */
export function listActivity(limit = 100): ActivityItem[] {
  return getDb()
    .select({
      id: activityLog.id,
      at: activityLog.at,
      source: activityLog.source,
      tokenName: apiTokens.name,
      summary: activityLog.summary,
    })
    .from(activityLog)
    .innerJoin(apiTokens, eq(apiTokens.id, activityLog.tokenId))
    .orderBy(desc(activityLog.id))
    .limit(limit)
    .all()
    .map((a) => ({ ...a, at: a.at.toISOString() }));
}
