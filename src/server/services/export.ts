// Settings → Data → Export everything: one JSON file with all that's his. Every table is either in it or in
// LEFT_OUT with the reason, which tests/integration/export.test.ts checks.
import { getTableColumns, isNull, type InferSelectModel } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import { listCalendars } from "./calendars";
import { linkStatus } from "./class-link";

/** In the file under these names. What he deleted isn't in it. */
export const EXPORTED = {
  settings: schema.settings,
  habits: schema.habits,
  habitLogs: schema.habitLogs,
  habitPauses: schema.habitPauses,
  habitSlips: schema.habitSlips,
  healthDays: schema.healthDays,
  wakeTimes: schema.wakeTimes,
  alarmLogs: schema.alarmLogs,

  lists: schema.lists,
  tasks: schema.tasks,
  subtasks: schema.subtasks,
  taskSeries: schema.taskSeries,
  taskImages: schema.taskImages,
  taskMoves: schema.taskMoves,
  templates: schema.templates,
  topTasks: schema.topTasks,
  inboxItems: schema.inboxItems,
  countdowns: schema.countdowns,
  parcels: schema.parcels,
  goals: schema.goals,
  goalMilestones: schema.goalMilestones,
  reviews: schema.reviews,
  reviewQuestions: schema.reviewQuestions,
  reviewAnswers: schema.reviewAnswers,

  classSeries: schema.classSeries,
  classExceptions: schema.classExceptions,
  assessments: schema.assessments,
  gradeTargets: schema.gradeTargets,

  mediaItems: schema.mediaItems,
  mediaScenes: schema.mediaScenes,
  mediaSceneBatches: schema.mediaSceneBatches,
  mediaCollections: schema.mediaCollections,
  mediaCollectionItems: schema.mediaCollectionItems,
  mediaPages: schema.mediaPages,
  mediaPageVersions: schema.mediaPageVersions,
  mediaPageTaste: schema.mediaPageTaste,
  readingLogs: schema.readingLogs,
  perfumes: schema.perfumes,
  perfumeNotes: schema.perfumeNotes,
  perfumeChanges: schema.perfumeChanges,
  people: schema.people,
  peopleGroups: schema.peopleGroups,
  personFacts: schema.personFacts,
  giftIdeas: schema.giftIdeas,
  brainItems: schema.brainItems,
  ideaCategories: schema.ideaCategories,
  recordLinks: schema.recordLinks,
  learnPlaylists: schema.learnPlaylists,
  learnVideos: schema.learnVideos,
  learnMoments: schema.learnMoments,

  moneyLists: schema.moneyLists,
  moneyCategories: schema.moneyCategories,
  moneyEntries: schema.moneyEntries,
  moneyShots: schema.moneyShots,
  subscriptions: schema.subscriptions,
  subscriptionRefusals: schema.subscriptionRefusals,
  splitGroups: schema.splitGroups,
  savedSplits: schema.savedSplits,

  tradingAccounts: schema.tradingAccounts,
  tradingInstruments: schema.tradingInstruments,
  setups: schema.setups,
  setupConditions: schema.setupConditions,
  tradeTags: schema.tradeTags,
  emotions: schema.emotions,
  tradingRules: schema.tradingRules,
  tradingSessions: schema.tradingSessions,
  tradingDays: schema.tradingDays,
  trades: schema.trades,
  tradePlans: schema.tradePlans,
  tradeTagLinks: schema.tradeTagLinks,
  tradeEmotions: schema.tradeEmotions,
  tradeConditions: schema.tradeConditions,
  ruleResults: schema.ruleResults,
  tradeScreenshots: schema.tradeScreenshots,
  tradeComments: schema.tradeComments,
  tradeImports: schema.tradeImports,
  csvTemplates: schema.csvTemplates,
  propAccounts: schema.propAccounts,
  practiceRuleSets: schema.practiceRuleSets,
  practiceAttempts: schema.practiceAttempts,
  practiceStages: schema.practiceStages,
  practicePayouts: schema.practicePayouts,

  solanaWallets: schema.solanaWallets,
  solanaTokens: schema.solanaTokens,
  solanaEvents: schema.solanaEvents,
  solanaPositions: schema.solanaPositions,
  solanaPositionEvents: schema.solanaPositionEvents,
  solanaCorrections: schema.solanaCorrections,
  solanaReflections: schema.solanaReflections,
  solanaPeriodReviews: schema.solanaPeriodReviews,
  solanaCounterparties: schema.solanaCounterparties,
  solanaAllocations: schema.solanaAllocations,
  solanaCaptures: schema.solanaCaptures,
  solanaPasses: schema.solanaPasses,
  extensionSettings: schema.extensionSettings,

  aiJobs: schema.aiJobs,
  activityLog: schema.activityLog,
} satisfies Record<string, SQLiteTable>;

/** Tables that aren't in the file, and why. */
export const LEFT_OUT = {
  users: "The sign-in.",
  sessions: "The sign-in.",
  passkeys: "The sign-in.",
  apiTokens: "Tokens.",
  oauthClients: "Connected apps.",
  oauthCodes: "Connected apps.",
  oauthTokens: "Connected apps.",
  pushSubscriptions: "Where to send a device its notifications.",
  externalCalendars: "Their links are secret. The file has their names and hosts, as calendars.",
  classLinks: "The link is secret. The file has its host, as timetableLink.",
  externalEvents: "A copy of other calendars.",
  linkClasses: "A copy of the timetable link. The classes are in classSeries.",
  newsFeed: "A copy of the news calendar.",
  fxRates: "Exchange rates, fetched again every day.",
  solanaRates: "Exchange rates, fetched again when they're missing.",
  tradeCandles: "Market data, which its terms don't let out of the app.",
  solanaTransactions: "What the chain sent, as it came. What was in it is in solanaEvents.",
  solanaSyncRuns: "How the syncing went.",
  mt5Accounts: "Where MetaTrader's trades go. The trades are in trades.",
  mt5Positions: "Which MetaTrader trades have come in already.",
  davItems: "What Apple Reminders saw last.",
  notificationLog: "Which notifications were sent, so none goes twice.",
} satisfies Partial<Record<keyof typeof schema, string>>;

type ExportedRows = { [K in keyof typeof EXPORTED]: InferSelectModel<(typeof EXPORTED)[K]>[] };

function liveRows(table: SQLiteTable): Record<string, unknown>[] {
  const { deletedAt } = getTableColumns(table) as Record<string, SQLiteColumn | undefined>;
  return getDb().select().from(table).where(deletedAt && isNull(deletedAt)).all();
}

export function exportEverything(now = new Date()) {
  const rows = Object.fromEntries(Object.entries(EXPORTED).map(([name, table]) => [name, liveRows(table)])) as ExportedRows;
  // The calendar link's token is as good as a password.
  const settings = rows.settings.map((row) => ({ ...row, calendarToken: undefined }));
  return {
    exportedAt: now.toISOString(),
    ...rows,
    settings,
    timetableLink: linkStatus()?.host ?? null,
    calendars: listCalendars().map(({ name, colour, host }) => ({ name, colour, host })),
  };
}

/** Lamports and token amounts are larger than JSON's numbers allow for, so they're written as text. */
export const exportJson = (data: ReturnType<typeof exportEverything>): string => JSON.stringify(data, (_, value) => (typeof value === "bigint" ? value.toString() : value), 2);
