import { and, asc, desc, eq, lt } from "drizzle-orm";
import { getDb } from "@/db/client";
import { activityLog, apiTokens, type Activity } from "@/db/schema";

const PAGE_SIZE = 50;

export type ActivityItem = {
  id: number;
  at: string;
  tokenName: string;
  summary: string;
  /** How it was made, e.g. "MCP · complete task". */
  via: string;
};

export type ActivityPage = { items: ActivityItem[]; more: boolean };
export type ActivityFilter = { tokenId?: number; /** Only entries older than this one. */ before?: number };

export type ActivityEntry = Pick<Activity, "source" | "tokenId" | "action" | "entity" | "entityId" | "summary">;

const SOURCE_NAMES: Record<Activity["source"], string> = { api: "REST", mcp: "MCP", caldav: "Reminders" };

export function recordActivity(entry: ActivityEntry): void {
  getDb().insert(activityLog).values(entry).run();
}

/** One page, newest first. */
export function listActivity({ tokenId, before }: ActivityFilter = {}, pageSize = PAGE_SIZE): ActivityPage {
  const rows = getDb()
    .select({
      id: activityLog.id,
      at: activityLog.at,
      source: activityLog.source,
      action: activityLog.action,
      entity: activityLog.entity,
      tokenName: apiTokens.name,
      summary: activityLog.summary,
    })
    .from(activityLog)
    .innerJoin(apiTokens, eq(apiTokens.id, activityLog.tokenId))
    .where(
      and(
        tokenId === undefined ? undefined : eq(activityLog.tokenId, tokenId),
        before === undefined ? undefined : lt(activityLog.id, before),
      ),
    )
    .orderBy(desc(activityLog.id))
    .limit(pageSize + 1)
    .all();
  return {
    items: rows.slice(0, pageSize).map(({ at, source, action, entity, ...rest }) => ({
      ...rest,
      at: at.toISOString(),
      via: `${SOURCE_NAMES[source]} · ${action} ${entity}`,
    })),
    more: rows.length > pageSize,
  };
}

/** Tokens that have made at least one change, for the filter. */
export function activityTokens(): { id: number; name: string }[] {
  return getDb()
    .selectDistinct({ id: apiTokens.id, name: apiTokens.name })
    .from(apiTokens)
    .innerJoin(activityLog, eq(apiTokens.id, activityLog.tokenId))
    .orderBy(asc(apiTokens.id))
    .all();
}
