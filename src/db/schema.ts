import { sql } from "drizzle-orm";
import {
  type AnySQLiteColumn,
  blob,
  customType,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { COLLECTION_STYLES, COLLECTION_TAGS, GENRES, ROUTES } from "@/lib/collections";
import { COUNTDOWN_FORMATS, DEFAULT_NEAR } from "@/lib/countdowns";
import { AI_JOB_STATUSES, AI_JOB_TARGETS, AI_JOB_TYPES } from "@/lib/ai-queue";
import { INBOX_DESTINATIONS } from "@/lib/capture";
import { BRAIN_KINDS, IDEA_SORTS, BRAIN_SOURCES, RECORD_TYPES, type Expansion } from "@/lib/brain";
import type { Candle } from "@/lib/candles";
import type { Drawing } from "@/lib/drawing";
import type { AccentSlot } from "@/lib/accent";
import type { ClaudeModule } from "@/lib/claude-access";
import type { CsvMapping, Preset } from "@/lib/trade-csv";
import type { FieldMarks } from "@/lib/field-marks";
import type { GoalSource } from "@/lib/goals";
import {
  BIASES,
  DIRECTIONS,
  LOGGED_SOURCES,
  NO_TRADE_REASONS,
  PLAN_KINDS,
  PLAN_STATUSES,
  PRICE_AFTER,
  RULE_AUTOS,
  RULE_RESULTS,
  TAG_POLARITIES,
  TRADE_KINDS,
  TRADE_SOURCES,
  type CoachReview,
  TRADING_MODES,
  TRADING_SIDES,
} from "@/lib/trading";
import { CORRECTION_TYPES, LINK_ROLES, POSITION_OUTCOMES, POSITION_STATUSES } from "@/lib/positions/types";
import { EVENT_KINDS, VENUES } from "@/lib/solana/parser/types";
import type { TrimmedTx } from "@/lib/solana/types";
import type { Capture, Pass } from "@/lib/extension/captures";
import type { StoredConfig } from "@/lib/extension/config";
import { DEFAULT_NEWS_FILTER, type HeldNews, NewsEvent, type NewsFilter } from "@/lib/news";
import { DRAWDOWN_KINDS, PROP_STAGES } from "@/lib/prop-firm";
import type { PracticeRules } from "@/lib/practice-rules";
import type { StageStatus } from "@/lib/prop-engine";
import { DEFAULT_POSITION_SIZING, type DailyRates, type PositionSizing } from "@/lib/position-size";
import type { CalmSettings } from "@/lib/trading-calm";
import { REVIEW_KINDS, type PlannedTask } from "@/lib/reviews";
import { CADENCES, CATEGORY_ICONS, CURRENCIES, HOME_CURRENCY, MONEY_KINDS, PROFIT_BY } from "@/lib/money";
import type { PartAmount, SplitPart } from "@/lib/splits";
import type { Seen } from "@/lib/class-changes";
import type { LinkClass } from "@/lib/class-link";
import { HEALTH_METRICS, LOG_SOURCES } from "@/lib/health";
import { PAGE_MOTIONS } from "@/lib/motion";
import { CLASS_KINDS, TONES, WEEKDAYS, WEEK_RULES } from "@/lib/classes";
import { HABIT_TYPES, SCHEDULES } from "@/lib/habits";
import { PARCEL_ISSUES, PARCEL_STATUSES, PARCEL_TRACKING, type ParcelEvent } from "@/lib/parcels";
import { MEDIA_KINDS, MEDIA_STATUSES, MEDIA_TABS, DETAIL_STATES, MINUTES_FROM, SCENE_STATES, type TmdbField } from "@/lib/media";
import type { DesignCheck } from "@/lib/page-design";
import type { Ground } from "@/lib/poster-ground";
import type { SceneRecipe } from "@/lib/scene";
import { FACTS, PHASES, SHAPE_NAMES, SHELVES, type FactsBy, type OriginalBottle, type PerfumeLook, type Said, type VaultFound, type WearQuestion } from "@/lib/perfumes";
import type { Recurrence } from "@/lib/recurrence";

const createdAt = () =>
  integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch('subsec') * 1000)`);

export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  createdAt: createdAt(),
});

export const sessions = sqliteTable("sessions", {
  // sha256 (hex) of the token in the cookie; the raw token is never stored.
  id: text("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
});

export const passkeys = sqliteTable("passkeys", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  credentialId: text("credential_id").notNull().unique(),
  publicKey: blob("public_key", { mode: "buffer" }).notNull(),
  counter: integer("counter").notNull().default(0),
  // JSON array of AuthenticatorTransport strings
  transports: text("transports"),
  name: text("name").notNull(),
  createdAt: createdAt(),
});

export const settings = sqliteTable("settings", {
  userId: integer("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  dayEndHour: integer("day_end_hour").notNull().default(4),
  morningTime: text("morning_time").notNull().default("08:00"),
  morningOn: integer("morning_on", { mode: "boolean" }).notNull().default(true),
  /** New rows are given DEFAULT_ACCENT: SQLite can only change the column's own default by rebuilding the table. */
  accent: text("accent").notNull().default("#08716b"),
  /** Egor's own accents, four at most. */
  accentSlots: text("accent_slots", { mode: "json" }).$type<AccentSlot[]>().notNull().default([]),
  theme: text("theme", { enum: ["system", "light", "dark"] }).notNull().default("system"),
  // Only seen in dark: graphite, or a pure black page for OLED screens.
  darkStyle: text("dark_style", { enum: ["graphite", "black"] }).notNull().default("graphite"),
  motion: text("motion", { enum: ["full", "calm"] }).notNull().default("full"),
  weekStart: text("week_start", { enum: ["monday", "sunday"] }).notNull().default("monday"),
  /** How the Ideas shelf is sorted. */
  ideaSort: text("idea_sort", { enum: IDEA_SORTS }).notNull().default("newest"),
  /** How one page makes way for the next. */
  pageMotion: text("page_motion", { enum: PAGE_MOTIONS }).notNull().default("glide"),
  calendarToken: text("calendar_token"),
  /** What the calendar link has besides tasks and classes. */
  calendarBirthdays: integer("calendar_birthdays", { mode: "boolean" }).notNull().default(true),
  calendarCountdowns: integer("calendar_countdowns", { mode: "boolean" }).notNull().default(true),
  /** Shows today's check habits as a list in Apple Reminders. */
  habitsInReminders: integer("habits_in_reminders", { mode: "boolean" }).notNull().default(false),
  /** One push late in the day when a habit with a streak is still open. */
  streakAlertOn: integer("streak_alert_on", { mode: "boolean" }).notNull().default(true),
  streakAlertTime: text("streak_alert_time").notNull().default("22:30"),
  /** Modules whose tools Claude may not use. Everything is on by default. */
  claudeModulesOff: text("claude_modules_off", { mode: "json" }).$type<ClaudeModule[]>().notNull().default([]),
  sleepFallAsleepMin: integer("sleep_fall_asleep_min").notNull().default(15),
  /** Monday of the last week whose wake-up prompt was answered or put off on Today. */
  sleepWeekAsked: text("sleep_week_asked"),
  /** One push a week that opens the weekly review. */
  reviewOn: integer("review_on", { mode: "boolean" }).notNull().default(true),
  /** 0 = Monday … 6 = Sunday. */
  reviewDay: integer("review_day").notNull().default(6),
  reviewTime: text("review_time").notNull().default("19:00"),
  /** When the session Egor trades (New York) usually opens, in Dublin time. newYorkOpen() gives a day's own time. */
  tradingOpenTime: text("trading_open_time").notNull().default("14:30"),
  /** Which trades the Trading tab shows, and what a new one starts as. */
  tradingMode: text("trading_mode", { enum: TRADING_MODES }).notNull().default("paper"),
  /** The side of the journal that was open last. Trading opens on it. */
  tradingSide: text("trading_side", { enum: TRADING_SIDES }).notNull().default("futures_forex"),
  /** Which news the Trading tab shows. */
  newsFilter: text("news_filter", { mode: "json" }).$type<NewsFilter>().notNull().default(DEFAULT_NEWS_FILTER),
  /** What the position size calculator remembers. */
  positionSizing: text("position_sizing", { mode: "json" }).$type<PositionSizing>().notNull().default(DEFAULT_POSITION_SIZING),
  // How loud results are in the trading journal, a setting for each idea (lib/trading-calm.ts).
  tradingNeutralColours: integer("trading_neutral_colours", { mode: "boolean" }).notNull().default(true),
  tradingLead: text("trading_lead", { enum: ["rules", "r", "money"] }).notNull().default("rules"),
  tradingWriteFirst: integer("trading_write_first", { mode: "boolean" }).notNull().default(true),
  tradingCalendar: text("trading_calendar", { enum: ["rules", "result"] }).notNull().default("rules"),
  tradingFoldTotals: text("trading_fold_totals", { enum: ["session", "always", "never"] }).notNull().default("session"),
  tradingRateRange: integer("trading_rate_range", { mode: "boolean" }).notNull().default(true),
  tradingRatesFrom: integer("trading_rates_from").$type<CalmSettings["tradingRatesFrom"]>().notNull().default(20),
  tradingWithoutBest: integer("trading_without_best", { mode: "boolean" }).notNull().default(true),
  tradingSizeDrift: integer("trading_size_drift").$type<CalmSettings["tradingSizeDrift"]>().notNull().default(50),
  tradingLuck: integer("trading_luck", { mode: "boolean" }).notNull().default(true),
  tradingLosingRuns: integer("trading_losing_runs", { mode: "boolean" }).notNull().default(true),
  tradingPlannedLoss: integer("trading_planned_loss", { mode: "boolean" }).notNull().default(true),
  tradingHideUntilWrap: integer("trading_hide_until_wrap", { mode: "boolean" }).notNull().default(true),
  tradingCompareLast: integer("trading_compare_last").$type<CalmSettings["tradingCompareLast"]>().notNull().default(20),
  /** A push when a parcel is out for delivery or needs him. */
  parcelsOn: integer("parcels_on", { mode: "boolean" }).notNull().default(true),
  /** When all-day tasks, birthdays and renewals are reminded. */
  allDayTime: text("all_day_time").notNull().default("09:00"),
  /** A push this many days before a subscription renews, for those with a reminder. */
  renewalDays: integer("renewal_days").notNull().default(2),
  /** A push this many days before a birthday. */
  birthdaysOn: integer("birthdays_on", { mode: "boolean" }).notNull().default(true),
  birthdayDays: integer("birthday_days").notNull().default(14),
  /** The most a day of those that can be missed. */
  dailyLimitOn: integer("daily_limit_on", { mode: "boolean" }).notNull().default(true),
  dailyLimit: integer("daily_limit").notNull().default(3),
  /** News that comes at any time (parcels, a missed backup) waits until they end. */
  quietOn: integer("quiet_on", { mode: "boolean" }).notNull().default(true),
  quietFrom: text("quiet_from").notNull().default("22:00"),
  quietUntil: text("quiet_until").notNull().default("08:00"),
  /** How many more parcels 17TRACK will follow. null: it hasn't been asked yet. */
  parcelsLeft: integer("parcels_left"),
  /** When the newest backup was made, and when the app last looked (services/backups.ts). */
  backupAt: integer("backup_at", { mode: "timestamp_ms" }),
  backupCheckedAt: integer("backup_checked_at", { mode: "timestamp_ms" }),
});

/** Films, shows, books and games. Books also have a reading log. */
export const mediaItems = sqliteTable(
  "media_items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    kind: text("kind", { enum: MEDIA_KINDS }).notNull(),
    title: text("title").notNull(),
    /** A book's author, a film's director, a show's channel or service, a game's studio. */
    creator: text("creator").notNull().default(""),
    year: integer("year"),
    status: text("status", { enum: MEDIA_STATUSES }).notNull().default("backlog"),
    /** 0.5 to 5 in halves. The column says integer, and SQLite keeps 4.5 in it as it is. */
    rating: integer("rating"),
    /** One line about it. */
    take: text("take").notNull().default(""),
    startedOn: text("started_on"),
    finishedOn: text("finished_on"),
    /** Its cover in image storage. */
    coverKey: text("cover_key"),
    /** Its key in the public database the details came from. */
    externalId: text("external_id"),
    /** All of it: a show's every episode. */
    minutes: integer("minutes"),
    minutesFrom: text("minutes_from", { enum: MINUTES_FROM }),
    /** A book's. */
    pages: integer("pages"),
    /** A show's. */
    seasons: integer("seasons"),
    episodes: integer("episodes"),
    releasedOn: text("released_on"),
    genres: text("genres", { mode: "json" }).$type<string[]>().notNull().default([]),
    /** The one it was made in, as two letters: "ja". */
    language: text("language"),
    /** One wide picture, in image storage. */
    backdropKey: text("backdrop_key"),
    /** Its cover's strongest colours, up to three. Empty: it's grey. */
    colours: text("colours", { mode: "json" }).$type<string[]>(),
    /** What its page stands on: its cover's background from top to bottom. Null: not looked at yet. */
    ground: text("ground", { mode: "json" }).$type<Ground>(),
    detailsState: text("details_state", { enum: DETAIL_STATES }).notNull().default("done"),
    detailsCheckedAt: integer("details_checked_at", { mode: "timestamp_ms" }),
    /** Which of its fields TMDB filled in. Seasons, episodes, release date, genres, language and backdrop only come from there. */
    tmdbFields: text("tmdb_fields", { mode: "json" }).$type<TmdbField[]>().notNull().default([]),
    createdAt: createdAt(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("media_items_kind_idx").on(t.kind, t.status), index("media_items_details_idx").on(t.detailsState)],
);

/** Up to six titles Claude draws at once. The next six wait until Egor has answered each of them. */
export const mediaSceneBatches = sqliteTable("media_scene_batches", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  createdAt: createdAt(),
});

/** What hangs in the air round a title's poster, on its page. One without a row waits to be drawn. */
export const mediaScenes = sqliteTable("media_scenes", {
  mediaId: integer("media_id")
    .primaryKey()
    .references(() => mediaItems.id, { onDelete: "cascade" }),
  /** Null: only the colours. One he took away stays here, for Undo. */
  recipe: text("recipe", { mode: "json" }).$type<SceneRecipe>(),
  state: text("state", { enum: SCENE_STATES }).notNull().default("waiting"),
  /** What Egor wants changed. */
  note: text("note").notNull().default(""),
  /** The one it is drawn in. Null: it's still to come, or it was drawn in a chat. */
  batchId: integer("batch_id").references(() => mediaSceneBatches.id),
  /** He asked for it, so it comes first. */
  askedAt: integer("asked_at", { mode: "timestamp_ms" }),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

/** Films, shows, books and games that belong together. A collection has an order and one card, a theme is a filter. */
export const mediaCollections = sqliteTable("media_collections", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  style: text("style", { enum: COLLECTION_STYLES }).notNull(),
  /** A line about it. */
  line: text("line").notNull().default(""),
  /** A theme with one fills itself. */
  genre: text("genre", { enum: GENRES }),
  /** How much of a collection he's watching. */
  route: text("route", { enum: ROUTES }).notNull().default("full"),
  pinned: integer("pinned", { mode: "boolean" }).notNull().default(false),
  openedAt: integer("opened_at", { mode: "timestamp_ms" }),
  createdAt: createdAt(),
  deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
});

export const mediaCollectionItems = sqliteTable(
  "media_collection_items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    collectionId: integer("collection_id")
      .notNull()
      .references(() => mediaCollections.id, { onDelete: "cascade" }),
    mediaId: integer("media_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    /** The heading it stands under: "Phase One". */
    section: text("section").notNull().default(""),
    tag: text("tag", { enum: COLLECTION_TAGS }).notNull().default("essential"),
    /** Why watch this. */
    note: text("note").notNull().default(""),
    addedBy: text("added_by", { enum: ["hand", "genre"] }).notNull().default("hand"),
    /** He took it out of a theme that fills itself, so it never comes back by itself. */
    takenOut: integer("taken_out", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [uniqueIndex("media_collection_items_once").on(t.collectionId, t.mediaId), index("media_collection_items_media_idx").on(t.mediaId)],
);

/** A page Claude designs: a theme's, a collection's or one of Media's tabs. It is for exactly one of the two. */
export const mediaPages = sqliteTable("media_pages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  collectionId: integer("collection_id")
    .unique()
    .references(() => mediaCollections.id, { onDelete: "cascade" }),
  tab: text("tab", { enum: MEDIA_TABS }).unique(),
  /** What he asked for last, in a line. */
  wish: text("wish").notNull().default(""),
  /** The design in use. Null: the app's own page. */
  versionId: integer("version_id"),
  /** When Claude last put one live. Its job is only done after that. */
  designedAt: integer("designed_at", { mode: "timestamp_ms" }),
  /** What the design in use looked like on his screen when it was last opened. */
  lastCheck: text("last_check", { mode: "json" }).$type<DesignCheck>(),
  createdAt: createdAt(),
});

/** Its designs. The last twenty are kept. */
export const mediaPageVersions = sqliteTable(
  "media_page_versions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    pageId: integer("page_id")
      .notNull()
      .references(() => mediaPages.id, { onDelete: "cascade" }),
    html: text("html").notNull(),
    /** What changed, in a line. */
    line: text("line").notNull(),
    /** The standard it was made by. */
    standard: integer("standard").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("media_page_versions_page_idx").on(t.pageId)],
);

/** What he always wants of a designed page, in short lines. */
export const mediaPageTaste = sqliteTable("media_page_taste", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  line: text("line").notNull(),
  createdAt: createdAt(),
  deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
});

/** Egor's perfumes. Each strength is one of its own, and so is each of Essence Vault's versions. */
export const perfumes = sqliteTable(
  "perfumes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    /** Without its line or number: "Sauvage", with intense and number saying the rest. */
    name: text("name").notNull(),
    house: text("house").notNull().default(""),
    strength: text("strength").notNull().default(""),
    year: integer("year"),
    perfumer: text("perfumer").notNull().default(""),
    family: text("family").notNull().default(""),
    shelf: text("shelf", { enum: SHELVES }).notNull().default("tried"),
    /** 0.5 to 5, in halves. */
    rating: real("rating"),
    /** One line about it. */
    take: text("take").notNull().default(""),
    /** Only asked about one he had. */
    buyAgain: integer("buy_again", { mode: "boolean" }),
    feel: text("feel", { mode: "json" }).$type<string[]>().notNull().default([]),
    wear: text("wear", { mode: "json" }).$type<string[]>().notNull().default([]),
    /** When Claude would wear it, until he makes them his. */
    wearByClaude: text("wear_by_claude", { mode: "json" }).$type<string[]>().notNull().default([]),
    /** What he took off, so Claude never puts it back. */
    wearRefused: text("wear_refused", { mode: "json" }).$type<string[]>().notNull().default([]),
    /** Claude's words on when to wear it best. */
    wearAdvice: text("wear_advice").notNull().default(""),
    wearQuestion: text("wear_question", { mode: "json" }).$type<WearQuestion>(),
    /** Ticks Claude asked about and he kept, so they aren't asked about again. */
    wearSettled: text("wear_settled", { mode: "json" }).$type<string[]>().notNull().default([]),
    shape: text("shape", { enum: SHAPE_NAMES }),
    look: text("look", { mode: "json" }).$type<PerfumeLook>(),
    /** What it smells like in simple words, by Claude. Without it the app works one out from the notes. */
    plain: text("plain").notNull().default(""),
    /** The bottle Claude would have picked if the library had it. */
    wantedShape: text("wanted_shape"),
    /** He has read that it's missing. */
    wantedShapeSeen: integer("wanted_shape_seen", { mode: "boolean" }).notNull().default(false),
    /** For one of Essence Vault's: the perfume it is inspired by. */
    originalId: integer("original_id").references((): AnySQLiteColumn => perfumes.id),
    /** How that one's bottle looks, for when it isn't on his shelves. */
    originalBottle: text("original_bottle", { mode: "json" }).$type<OriginalBottle>(),
    intense: integer("intense", { mode: "boolean" }).notNull().default(false),
    /** Essence Vault's number for it. */
    number: text("number"),
    /** Essence Vault's versions the look-up found. */
    vaultFound: text("vault_found", { mode: "json" }).$type<VaultFound[]>().notNull().default([]),
    /** The database its details came from, and its key there. */
    source: text("source", { enum: ["scentverdict", "scento"] }),
    externalId: text("external_id"),
    factsBy: text("facts_by", { mode: "json" }).$type<FactsBy>().notNull().default({}),
    createdAt: createdAt(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("perfumes_shelf_idx").on(t.shelf)],
);

export const perfumeNotes = sqliteTable(
  "perfume_notes",
  {
    perfumeId: integer("perfume_id")
      .notNull()
      .references(() => perfumes.id),
    phase: text("phase", { enum: PHASES }).notNull(),
    name: text("name").notNull(),
    position: integer("position").notNull(),
    /** What kind of smell the database says it is. */
    family: text("family"),
    /** 1: he likes it, -1: not for him. */
    said: integer("said").$type<Said>().notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.perfumeId, t.phase, t.name] })],
);

/** What Claude would change about a perfume. Nothing already there changes until Egor says so. */
export const perfumeChanges = sqliteTable(
  "perfume_changes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    perfumeId: integer("perfume_id")
      .notNull()
      .references(() => perfumes.id),
    field: text("field", { enum: FACTS }).notNull(),
    before: text("before", { mode: "json" }).$type<unknown>(),
    after: text("after", { mode: "json" }).$type<unknown>(),
    /** Where Claude found it. */
    source: text("source").notNull().default(""),
    status: text("status", { enum: ["waiting", "replaced", "kept"] }).notNull().default("waiting"),
    createdAt: createdAt(),
  },
  (t) => [index("perfume_changes_waiting_idx").on(t.perfumeId, t.status)],
);

/** What people belong to, with its other names: College is also uni and TU Dublin. */
export const peopleGroups = sqliteTable("people_groups", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  aliases: text("aliases", { mode: "json" }).$type<string[]>().notNull().default([]),
  createdAt: createdAt(),
});

/** People Egor knows (Brain). Searched through people_fts and people_trigrams, which services/people-index.ts keeps up to date. */
export const people = sqliteTable(
  "people",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    groupId: integer("group_id").references(() => peopleGroups.id, { onDelete: "set null" }),
    /** Who they are, in one line. */
    description: text("description").notNull().default(""),
    /** "2005-03-14", or "03-14" when the year isn't known. */
    birthday: text("birthday"),
    notes: text("notes").notNull().default(""),
    createdAt: createdAt(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("people_group_idx").on(t.groupId)],
);

/** One line each: "Trades gold". */
export const personFacts = sqliteTable(
  "person_facts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    personId: integer("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    createdAt: createdAt(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("person_facts_person_idx").on(t.personId)],
);

export const giftIdeas = sqliteTable(
  "gift_ideas",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    personId: integer("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    /** The day it was given. */
    givenOn: text("given_on"),
    createdAt: createdAt(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("gift_ideas_person_idx").on(t.personId)],
);

export const habits = sqliteTable("habits", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  emoji: text("emoji").notNull().default(""),
  type: text("type", { enum: HABIT_TYPES }).notNull().default("check"),
  // A day's count, or minutes for a duration habit.
  target: integer("target").notNull().default(1),
  unit: text("unit"),
  schedule: text("schedule", { enum: SCHEDULES })
    .notNull()
    .default("daily"),
  // Bit 0 = Monday … bit 6 = Sunday. Only used when schedule = 'weekdays'.
  weekdays: integer("weekdays").notNull().default(127),
  // Days a week. Only used when schedule = 'weekly'.
  perWeek: integer("per_week").notNull().default(3),
  // A running timer of a duration habit. Kept here so it survives closing the app.
  timerStartedAt: integer("timer_started_at", { mode: "timestamp_ms" }),
  reminderTime: text("reminder_time"),
  // Ticks itself from Apple Health once the metric reaches the threshold. Both set or both null.
  healthMetric: text("health_metric", { enum: HEALTH_METRICS }),
  healthThreshold: integer("health_threshold"),
  // The book it's about: ticking it asks what was read. Asked from the day they were linked.
  mediaId: integer("media_id").references(() => mediaItems.id, { onDelete: "set null" }),
  mediaSince: text("media_since"),
  // Habits with the same number share one streak. null: not linked. An archived one keeps its number, so restoring it links it again.
  streakGroup: integer("streak_group"),
  sortOrder: integer("sort_order").notNull().default(0),
  archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
  createdAt: createdAt(),
});

export const habitLogs = sqliteTable(
  "habit_logs",
  {
    habitId: integer("habit_id")
      .notNull()
      .references(() => habits.id, { onDelete: "cascade" }),
    date: text("date").notNull(),
    value: integer("value").notNull(),
    // skipped: let off that day, so it neither counts nor breaks a streak. Its value is kept but doesn't count.
    status: text("status", { enum: ["done", "skipped"] }).notNull().default("done"),
    // One line about the day. A row may hold only a note.
    note: text("note").notNull().default(""),
    // Who set the value: the user (app, API, Reminders) or an Apple Health sync.
    source: text("source", { enum: LOG_SOURCES }).notNull().default("manual"),
  },
  (t) => [primaryKey({ columns: [t.habitId, t.date] })],
);

/** "Pause until": the habit is hidden and its streak kept. Kept after it ends, so those days stay let off. */
export const habitPauses = sqliteTable(
  "habit_pauses",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    habitId: integer("habit_id")
      .notNull()
      .references(() => habits.id, { onDelete: "cascade" }),
    // Both days included.
    fromDate: text("from_date").notNull(),
    toDate: text("to_date").notNull(),
  },
  (t) => [index("habit_pauses_habit").on(t.habitId)],
);

/** A slip of a quit habit. */
export const habitSlips = sqliteTable(
  "habit_slips",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    habitId: integer("habit_id")
      .notNull()
      .references(() => habits.id, { onDelete: "cascade" }),
    at: integer("at", { mode: "timestamp_ms" }).notNull(),
    // The app day it counts for, fixed when it's logged.
    date: text("date").notNull(),
    note: text("note").notNull().default(""),
  },
  (t) => [index("habit_slips_habit").on(t.habitId, t.date)],
);

export const lists = sqliteTable("lists", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  isInbox: integer("is_inbox", { mode: "boolean" }).notNull().default(false),
});

/**
 * What a repeating task looks like next time. The next task is made from this row when the
 * current one is completed, so a change to "just this one" never reaches the ones after it.
 */
export const taskSeries = sqliteTable("task_series", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  rule: text("rule", { mode: "json" }).$type<Recurrence>().notNull(),
  listId: integer("list_id")
    .notNull()
    .references(() => lists.id),
  title: text("title").notNull(),
  notes: text("notes").notNull().default(""),
  priority: integer("priority").notNull().default(0),
  dueTime: text("due_time"),
  reminderOffsetMin: integer("reminder_offset_min"),
  createdAt: createdAt(),
});

export const tasks = sqliteTable(
  "tasks",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    listId: integer("list_id")
      .notNull()
      .references(() => lists.id),
    title: text("title").notNull(),
    notes: text("notes").notNull().default(""),
    priority: integer("priority").notNull().default(0),
    dueDate: text("due_date"),
    dueTime: text("due_time"),
    reminderOffsetMin: integer("reminder_offset_min"),
    completedAt: integer("completed_at", { mode: "timestamp_ms" }),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
    sortOrder: integer("sort_order").notNull().default(0),
    seriesId: integer("series_id").references(() => taskSeries.id),
    // The date in the series this task stands for. It stays when just this one is moved.
    seriesDate: text("series_date"),
    // What Apple Reminders calls a task that was made there: its file name and its UID.
    // Tasks made in the app have neither and go by their id.
    davName: text("dav_name"),
    davUid: text("dav_uid"),
    isAssignment: integer("is_assignment", { mode: "boolean" }).notNull().default(false),
    /** The class module an assignment is for: its code, or its title when it has none. */
    classModule: text("class_module"),
    /** The book it's about. The next one of a repeating task takes it over. */
    mediaId: integer("media_id").references(() => mediaItems.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch('subsec') * 1000)`),
  },
  (t) => [
    index("tasks_list_idx").on(t.listId),
    index("tasks_due_idx").on(t.dueDate),
    index("tasks_series_idx").on(t.seriesId),
    uniqueIndex("tasks_dav_name_idx").on(t.davName),
    index("tasks_dav_uid_idx").on(t.davUid),
  ],
);

/** A picture in a task's notes, in blob storage. The next one of a repeating task shares the file, so a key can be in more than one row. */
export const taskImages = sqliteTable(
  "task_images",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    taskId: integer("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("task_images_task_idx").on(t.taskId), index("task_images_key_idx").on(t.key)],
);

/** Each time a task that was due, or overdue, got a later date. The reviews see what was carried over and what keeps being put off. */
export const taskMoves = sqliteTable(
  "task_moves",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    taskId: integer("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    fromDate: text("from_date").notNull(),
    toDate: text("to_date").notNull(),
    at: integer("at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("task_moves_task_idx").on(t.taskId), index("task_moves_at_idx").on(t.at)],
);

/** What Egor read, in his words. One for each day of a habit and one for each task; a removed one keeps its place, so that day isn't asked again. */
export const readingLogs = sqliteTable(
  "reading_logs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    mediaId: integer("media_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    date: text("date").notNull(),
    summary: text("summary").notNull(),
    /** Where he got to, e.g. "Chapter 7". */
    position: text("position").notNull().default(""),
    habitId: integer("habit_id").references(() => habits.id, { onDelete: "set null" }),
    taskId: integer("task_id").references(() => tasks.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (t) => [
    index("reading_logs_media_idx").on(t.mediaId, t.date),
    uniqueIndex("reading_logs_habit_idx").on(t.habitId, t.date),
    uniqueIndex("reading_logs_task_idx").on(t.taskId),
  ],
);

export const subtasks = sqliteTable(
  "subtasks",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    taskId: integer("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    done: integer("done", { mode: "boolean" }).notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("subtasks_task_idx").on(t.taskId)],
);

/** One task of a template. Dates count from the day the template is used. */
export type TaskBlueprint = {
  title: string;
  /** Days after the start date, or null for a task without a due date. */
  offsetDays: number | null;
  dueTime: string | null;
  /** null puts it in the Inbox. */
  listId: number | null;
  priority: number;
};

export const templates = sqliteTable("templates", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  tasks: text("tasks", { mode: "json" }).$type<TaskBlueprint[]>().notNull(),
  createdAt: createdAt(),
  deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
});

/**
 * A class that repeats every week between two dates. Changing it "from now on" ends this row and
 * starts a new one, so past weeks keep what they were.
 */
export const classSeries = sqliteTable("class_series", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  moduleCode: text("module_code").notNull().default(""),
  title: text("title").notNull(),
  kind: text("kind", { enum: CLASS_KINDS }).notNull().default("lecture"),
  room: text("room").notNull().default(""),
  lecturer: text("lecturer").notNull().default(""),
  weekday: text("weekday", { enum: WEEKDAYS }).notNull(),
  start: text("start").notNull(),
  end: text("end").notNull(),
  validFrom: text("valid_from").notNull(),
  // null: no end date.
  validUntil: text("valid_until"),
  // Any day of week 1. Odd, even and custom weeks count from it, also after valid_from has moved on.
  weekOne: text("week_one").notNull(),
  weekRule: text("week_rule", { enum: WEEK_RULES }).notNull().default("all"),
  // The week numbers of a custom rule.
  weeks: text("weeks", { mode: "json" }).$type<number[]>().notNull().default([]),
  excludedDates: text("excluded_dates", { mode: "json" }).$type<string[]>().notNull().default([]),
  colour: text("colour", { enum: TONES }).notNull(),
  // Set when it follows the timetable link. "From now on" splits a class, so several can share one.
  linkClassId: integer("link_class_id").references(() => linkClasses.id),
  createdAt: createdAt(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch('subsec') * 1000)`),
  deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
});

/** Something that counts towards a module's grade (§4). Weight and mark are hundredths of a percent. */
export const assessments = sqliteTable(
  "assessments",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    /** The module's code, or its title when it has none, as on assignments. */
    module: text("module").notNull(),
    name: text("name").notNull(),
    weight: integer("weight").notNull(),
    /** null: not marked yet. */
    mark: integer("mark"),
    /** The day it's on, or has to be handed in. */
    dueDate: text("due_date"),
    /** The assignment made from it. */
    taskId: integer("task_id").references(() => tasks.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("assessments_module_idx").on(t.module)],
);

/** The grade aimed for in a module, in hundredths of a percent. No row: a pass. */
export const gradeTargets = sqliteTable("grade_targets", {
  module: text("module").primaryKey(),
  target: integer("target").notNull(),
});

/** The college's calendar link the timetable follows. At most one isn't deleted. */
export const classLinks = sqliteTable("class_links", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // As good as a password, so it's encrypted (server/secret-box.ts). Emptied on removal.
  encryptedUrl: text("encrypted_url").notNull(),
  // The Mondays that count as week 1, one for each college year. Empty until the first fetch.
  weekOnes: text("week_ones", { mode: "json" }).$type<string[]>().notNull().default([]),
  // Events of the last fetch that can't be a class, such as whole days.
  skipped: integer("skipped").notNull().default(0),
  createdAt: createdAt(),
  lastTriedAt: integer("last_tried_at", { mode: "timestamp_ms" }),
  lastFetchedAt: integer("last_fetched_at", { mode: "timestamp_ms" }),
  lastError: text("last_error"),
  // It had classes to come and suddenly has none. They stay until the user says otherwise.
  foundEmpty: integer("found_empty", { mode: "boolean" }).notNull().default(false),
  deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
});

/** What the link last said about each class. Where a class in the timetable differs, the user changed it. */
export const linkClasses = sqliteTable("link_classes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  linkId: integer("link_id")
    .notNull()
    .references(() => classLinks.id),
  // Only the weeks that were still to come. None: it's over, or gone from the link.
  value: text("value", { mode: "json" }).$type<LinkClass>().notNull(),
  // What it said when the user last looked. Where the link says something else now, there's a change to review.
  seen: text("seen", { mode: "json" }).$type<Seen>().notNull(),
});

/** One week in which a class is off, or at another day, time or room. */
export const classExceptions = sqliteTable(
  "class_exceptions",
  {
    seriesId: integer("series_id")
      .notNull()
      .references(() => classSeries.id, { onDelete: "cascade" }),
    // The day it would have been on.
    date: text("date").notNull(),
    kind: text("kind", { enum: ["cancelled", "moved"] }).notNull(),
    // For a moved class: what's different. null means as usual.
    newDate: text("new_date"),
    newStart: text("new_start"),
    newEnd: text("new_end"),
    newRoom: text("new_room"),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch('subsec') * 1000)`),
  },
  (t) => [primaryKey({ columns: [t.seriesId, t.date] })],
);

/** Calendars from elsewhere, read through their private iCal link. */
export const externalCalendars = sqliteTable("external_calendars", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  // The link is as good as a password, so it's encrypted (server/secret-box.ts). Emptied on removal.
  encryptedUrl: text("encrypted_url").notNull(),
  colour: text("colour", { enum: TONES }).notNull(),
  createdAt: createdAt(),
  lastTriedAt: integer("last_tried_at", { mode: "timestamp_ms" }),
  lastFetchedAt: integer("last_fetched_at", { mode: "timestamp_ms" }),
  // Why the last try failed, in words for the user. null when it worked.
  lastError: text("last_error"),
  deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
});

/** What those calendars had on the last fetch, repeats written out. Replaced as a whole each time. */
export const externalEvents = sqliteTable(
  "external_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    calendarId: integer("calendar_id")
      .notNull()
      .references(() => externalCalendars.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    location: text("location").notNull().default(""),
    // In Dublin time. Without a start time it lasts all day; the end date is the last day it's on.
    date: text("date").notNull(),
    start: text("start"),
    endDate: text("end_date").notNull(),
    end: text("end"),
  },
  (t) => [index("external_events_date_idx").on(t.date), index("external_events_calendar_idx").on(t.calendarId)],
);

export const pushSubscriptions = sqliteTable("push_subscriptions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  deviceLabel: text("device_label").notNull().default(""),
  createdAt: createdAt(),
});

export const notificationLog = sqliteTable("notification_log", {
  key: text("key").primaryKey(),
  sentAt: integer("sent_at", { mode: "timestamp_ms" }).notNull(),
  /** Essential ones (a class soon, a deadline today) don't count towards the daily soft cap. */
  essential: integer("essential", { mode: "boolean" }).notNull().default(false),
});

/** Apps that may ask to connect by signing in (OAuth), such as Claude. They register themselves. */
export const oauthClients = sqliteTable("oauth_clients", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  redirectUris: text("redirect_uris", { mode: "json" }).$type<string[]>().notNull(),
  createdAt: createdAt(),
});

export const apiTokens = sqliteTable("api_tokens", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  // sha256 (hex) of the token; the raw token is shown once and never stored.
  tokenHash: text("token_hash").notNull().unique(),
  // Set for a connection made by signing in. Its real, short-lived tokens are in oauth_tokens;
  // token_hash then matches nothing.
  clientId: text("client_id").references(() => oauthClients.id),
  // caldav: an app password for Apple Reminders. extension: the Chrome extension's, only for /api/ext.
  // Neither is any use for the API or MCP.
  scope: text("scope", { enum: ["read", "write", "caldav", "extension", "countdowns", "metatrader"] }).notNull(),
  createdAt: createdAt(),
  lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }),
  revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
});

/** Handed to the app after consent and swapped for tokens straight away. */
export const oauthCodes = sqliteTable("oauth_codes", {
  hash: text("hash").primaryKey(),
  clientId: text("client_id")
    .notNull()
    .references(() => oauthClients.id, { onDelete: "cascade" }),
  redirectUri: text("redirect_uri").notNull(),
  codeChallenge: text("code_challenge").notNull(),
  scope: text("scope", { enum: ["read", "write"] }).notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  // The connection it was swapped for. A second try with the same code ends that connection.
  connectionId: integer("connection_id").references(() => apiTokens.id, { onDelete: "cascade" }),
});

export const oauthTokens = sqliteTable(
  "oauth_tokens",
  {
    hash: text("hash").primaryKey(),
    connectionId: integer("connection_id")
      .notNull()
      .references(() => apiTokens.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["access", "refresh"] }).notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    // A refresh token works once. Kept afterwards to notice when it's used again.
    usedAt: integer("used_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("oauth_tokens_connection_idx").on(t.connectionId)],
);

/**
 * What Apple Reminders could last see of each list. Comparing it with the tasks as they are now
 * gives the changes since a sync token, whichever part of the app made them.
 */
export const davItems = sqliteTable(
  "dav_items",
  {
    // A list's id, or "habits".
    collection: text("collection").notNull(),
    name: text("name").notNull(),
    // null once it's gone from the list.
    etag: text("etag"),
    // The sync in which it last changed. The highest one in a list is the list's sync token.
    seq: integer("seq").notNull(),
  },
  (t) => [primaryKey({ columns: [t.collection, t.name] })],
);

/** Every change made through the API, MCP or Apple Reminders (CalDAV). Changes made in the app aren't logged. */
/** Notes captured with the + button, waiting in the Inbox until they are sorted. */
export const inboxItems = sqliteTable(
  "inbox_items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    text: text("text").notNull(),
    /** The key of its photo in image storage. */
    photoKey: text("photo_key"),
    createdAt: createdAt(),
    sortedAt: integer("sorted_at", { mode: "timestamp_ms" }),
    sortedTo: text("sorted_to", { enum: INBOX_DESTINATIONS }),
    /** The task it became, when sorted to a task. */
    taskId: integer("task_id").references(() => tasks.id),
    /** Who it is about, when sorted to a person. */
    personId: integer("person_id").references(() => people.id),
  },
  (t) => [index("inbox_items_sorted_idx").on(t.sortedAt)],
);

/** Work queued for Claude (§7). Open = queued or claimed; one open job per type and target. */
export const aiJobs = sqliteTable(
  "ai_jobs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    type: text("type", { enum: AI_JOB_TYPES }).notNull(),
    targetTable: text("target_table", { enum: AI_JOB_TARGETS }).notNull(),
    targetId: integer("target_id").notNull(),
    status: text("status", { enum: AI_JOB_STATUSES }).notNull().default("queued"),
    createdAt: createdAt(),
    claimedAt: integer("claimed_at", { mode: "timestamp_ms" }),
    doneAt: integer("done_at", { mode: "timestamp_ms" }),
    /** What was done, in a line. */
    result: text("result"),
    /** Why it was dismissed. */
    error: text("error"),
  },
  (t) => [
    uniqueIndex("ai_jobs_open_idx")
      .on(t.type, t.targetTable, t.targetId)
      .where(sql`${t.status} in ('queued', 'claimed')`),
    index("ai_jobs_target_idx").on(t.targetTable, t.targetId),
  ],
);

/** A wake-up time set for one morning. */
export const wakeTimes = sqliteTable("wake_times", {
  date: text("date").primaryKey(),
  time: text("time").notNull(),
});

/** The alarm the bedtime Shortcut set, one a night: a later one replaces it. */
export const alarmLogs = sqliteTable(
  "alarm_logs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    setAt: integer("set_at", { mode: "timestamp_ms" }).notNull(),
    alarmAt: integer("alarm_at", { mode: "timestamp_ms" }).notNull(),
    cycles: integer("cycles").notNull(),
  },
  (t) => [index("alarm_logs_set_idx").on(t.setAt)],
);

// The trading journal (§6). One trades table for every source; a Solana position is a trade too.

export const tradingAccounts = sqliteTable("trading_accounts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  source: text("source", { enum: LOGGED_SOURCES }).notNull(),
  /** ISO 4217. Every trade in the account is in it. */
  currency: text("currency").notNull().default("USD"),
  /** A practice evaluation (practice_attempts). It only takes paper trades. */
  practice: integer("practice", { mode: "boolean" }).notNull().default(false),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  createdAt: createdAt(),
});

/** The rules of a practice account. A change adds a version: an attempt keeps the ones it started with. */
export const practiceRuleSets = sqliteTable(
  "practice_rule_sets",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    accountId: integer("account_id").notNull().references(() => tradingAccounts.id),
    version: integer("version").notNull(),
    rules: text("rules", { mode: "json" }).$type<PracticeRules>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("practice_rule_sets_version_unique").on(t.accountId, t.version)],
);

/** One run at a practice account: its evaluation stages in order, then funded. */
export const practiceAttempts = sqliteTable(
  "practice_attempts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    accountId: integer("account_id").notNull().references(() => tradingAccounts.id),
    /** 1, 2, 3 … within its account. */
    number: integer("number").notNull(),
    /** Copied when it starts, with their version: editing the rules only affects the next attempt. */
    version: integer("version").notNull(),
    rules: text("rules", { mode: "json" }).$type<PracticeRules>().notNull(),
    startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
    /** Egor stopped it. One that failed or passed isn't stopped: that follows from its trades. */
    stoppedAt: integer("stopped_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("practice_attempts_number_unique").on(t.accountId, t.number)],
);

/** A stage of an attempt. Trades belong to it through their account and closing time. */
export const practiceStages = sqliteTable(
  "practice_stages",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    attemptId: integer("attempt_id").notNull().references(() => practiceAttempts.id),
    /** Its place in the rules, from 0. */
    stage: integer("stage").notNull(),
    startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
    /** Something came after it: from here on its result stays as it was. Null: worked out from its trades each time. */
    closedAt: integer("closed_at", { mode: "timestamp_ms" }),
    outcome: text("outcome", { mode: "json" }).$type<StageStatus>(),
    /** Its trades as they were when it closed, to notice a later change. */
    tradesKey: text("trades_key"),
  },
  (t) => [uniqueIndex("practice_stages_stage_unique").on(t.attemptId, t.stage)],
);

export const practicePayouts = sqliteTable(
  "practice_payouts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    stageId: integer("stage_id").notNull().references(() => practiceStages.id),
    at: integer("at", { mode: "timestamp_ms" }).notNull(),
    /** What left the account, and Egor's share of it. */
    amountMinor: integer("amount_minor").notNull(),
    receivedMinor: integer("received_minor").notNull(),
  },
  (t) => [index("practice_payouts_stage_idx").on(t.stageId)],
);

/** The prop firm's rules for a trading account, as Egor copied them from the firm's page. Amounts in the account's minor units. */
export const propAccounts = sqliteTable("prop_accounts", {
  accountId: integer("account_id")
    .primaryKey()
    .references(() => tradingAccounts.id),
  firm: text("firm").notNull(),
  stage: text("stage", { enum: PROP_STAGES }).notNull(),
  sizeMinor: integer("size_minor").notNull(),
  targetMinor: integer("target_minor"),
  dailyLossMinor: integer("daily_loss_minor"),
  drawdownMinor: integer("drawdown_minor").notNull(),
  drawdownKind: text("drawdown_kind", { enum: DRAWDOWN_KINDS }).notNull(),
  /** A trailing floor stops rising at this balance. null: never. */
  floorStopsMinor: integer("floor_stops_minor"),
  consistencyPercent: integer("consistency_percent"),
  payoutDates: text("payout_dates", { mode: "json" }).$type<string[]>().notNull().default([]),
  /** Trades count from this day of the firm's. */
  startedOn: text("started_on").notNull(),
  /** When the firm's day begins, in Dublin: the daily limit starts again then. */
  dayStartsAt: text("day_starts_at").notNull().default("23:00"),
  createdAt: createdAt(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
});

/** Which side of the journal picks from it. Null: both. */
const listSide = () => text("side", { enum: TRADING_SIDES });

/** What Egor trades, for the pickers. A trade keeps its instrument as text, so nothing here changes one that's logged. */
export const tradingInstruments = sqliteTable("trading_instruments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  source: text("source", { enum: LOGGED_SOURCES }).notNull(),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  createdAt: createdAt(),
});

/** What the trade was: a named setup ("Opening range break"). */
export const setups = sqliteTable("setups", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  side: listSide(),
  /** What it is and why it works, in Egor's words. */
  idea: text("idea"),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  createdAt: createdAt(),
});

/** What has to be there before a setup is taken. One he dropped is archived: trades marked by it keep the mark. */
export const setupConditions = sqliteTable(
  "setup_conditions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    setupId: integer("setup_id").notNull().references(() => setups.id),
    text: text("text").notNull(),
    position: integer("position").notNull(),
    archived: integer("archived", { mode: "boolean" }).notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("setup_conditions_setup_idx").on(t.setupId)],
);

/** Mistake or positive tags, shared by every source. Archiving hides one from pickers and keeps its history. */
export const tradeTags = sqliteTable("trade_tags", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  polarity: text("polarity", { enum: TAG_POLARITIES }).notNull(),
  side: listSide(),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  createdAt: createdAt(),
});

export const emotions = sqliteTable("emotions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  createdAt: createdAt(),
});

export const tradingRules = sqliteTable("trading_rules", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  description: text("description"),
  side: listSide(),
  /** It marks itself and can't be marked by hand. null: Egor marks it. */
  auto: text("auto", { enum: RULE_AUTOS }),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  /** Trades before it still needed it. null while archived: that was before this was kept. */
  archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
  createdAt: createdAt(),
});

/** A trading day's plan and the pre-session mood tap. One per app day and side of the journal. */
export const tradingSessions = sqliteTable(
  "trading_sessions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    date: text("date").notNull(),
    side: text("side", { enum: TRADING_SIDES }).notNull().default("futures_forex"),
    plan: text("plan"),
    bias: text("bias", { enum: BIASES }),
    maxTrades: integer("max_trades"),
    /** 1–5, asked only here. */
    mood: integer("mood"),
    createdAt: createdAt(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [uniqueIndex("trading_sessions_date_side_unique").on(t.date, t.side)],
);

/** A column mapping saved for reuse, one per platform export. */
export const csvTemplates = sqliteTable("csv_templates", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  preset: text("preset").$type<Preset>(),
  source: text("source", { enum: LOGGED_SOURCES }).notNull(),
  accountId: integer("account_id").references(() => tradingAccounts.id),
  mapping: text("mapping", { mode: "json" }).$type<CsvMapping>().notNull(),
  createdAt: createdAt(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export type ImportProblem = { row: number; error: string };

/** One CSV import and its report. */
export const tradeImports = sqliteTable("trade_imports", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  templateId: integer("template_id").references(() => csvTemplates.id),
  filename: text("filename").notNull(),
  rows: integer("rows").notNull(),
  imported: integer("imported").notNull(),
  duplicates: integer("duplicates").notNull(),
  problems: text("problems", { mode: "json" }).$type<ImportProblem[]>().notNull(),
  createdAt: createdAt(),
});

/** Claude's side of a trade, plan or day, kept apart from Egor's words. */
const reviewColumns = () => ({
  coach: text("coach", { mode: "json" }).$type<CoachReview>(),
  /** Fields Claude read from a screenshot (field-marks.ts). */
  marks: text("marks", { mode: "json" }).$type<FieldMarks>().notNull().default({}),
});

export const trades = sqliteTable(
  "trades",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    source: text("source", { enum: TRADE_SOURCES }).notNull(),
    /** Live, paper or backtest. Never added together in the stats. */
    kind: text("kind", { enum: TRADE_KINDS }).notNull().default("live"),
    accountId: integer("account_id").references(() => tradingAccounts.id),
    /** Instrument, direction, entry price and size can be added later: see missingDetails(). */
    instrument: text("instrument"),
    direction: text("direction", { enum: DIRECTIONS }),
    /** Noon of its day while the time isn't known, so it still sorts and belongs to that day. */
    entryAt: integer("entry_at", { mode: "timestamp_ms" }).notNull(),
    entryTimeKnown: integer("entry_time_known", { mode: "boolean" }).notNull().default(true),
    exitAt: integer("exit_at", { mode: "timestamp_ms" }),
    /** Prices and size are decimal strings, exactly as entered or exported. */
    entryPrice: text("entry_price"),
    exitPrice: text("exit_price"),
    stopPrice: text("stop_price"),
    targetPrice: text("target_price"),
    /** The worst and best price while it was open, where an account's rules look at open profit and loss. */
    worstPrice: text("worst_price"),
    bestPrice: text("best_price"),
    size: text("size"),
    /** Money in minor units of currency. P&L is before fees; null while the trade is open. */
    pnlMinor: integer("pnl_minor"),
    /** The P&L was worked out from a forex pair's prices, not typed: it follows them when they change. */
    pnlAuto: integer("pnl_auto", { mode: "boolean" }).notNull().default(false),
    /** Costs: commission, exchange fees, swap. */
    feesMinor: integer("fees_minor").notNull().default(0),
    currency: text("currency").notNull().default("USD"),
    setupId: integer("setup_id").references(() => setups.id),
    lesson: text("lesson"),
    /** Looking back on a day the market was closed: whether he'd take it again. */
    takeAgain: text("take_again", { enum: ["yes", "no"] }),
    /** News that came out while it was open. Kept: the feed only holds one week. */
    heldNews: text("held_news", { mode: "json" }).$type<HeldNews[]>(),
    /** High impact news up to an hour around it, for a firm's news rule. Null: that week's calendar wasn't known. */
    nearNews: text("near_news", { mode: "json" }).$type<HeldNews[]>(),
    ...reviewColumns(),
    /** Claude's review from before the coach had three parts. Not written any more, still shown. */
    claudeNotes: text("claude_notes"),
    claudeFlags: text("claude_flags", { mode: "json" }).$type<string[]>(),
    claudeAddition: text("claude_addition"),
    claudeReviewedAt: integer("claude_reviewed_at", { mode: "timestamp_ms" }),
    importId: integer("import_id").references(() => tradeImports.id),
    /** Instrument, times and size: an import skips a trade it already has. */
    dedupeKey: text("dedupe_key").notNull(),
    /** Solana only: the position this trade is, wallet:mint:first buy. A rebuild finds its trade by it. */
    positionKey: text("position_key").unique(),
    createdAt: createdAt(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    /** Removed in the app. Kept for the activity history; left out everywhere else. */
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("trades_entry_idx").on(t.entryAt), index("trades_dedupe_idx").on(t.dedupeKey)],
);

/** A trade Egor planned, taken or not. For journaling only: never part of the stats. */
export const tradePlans = sqliteTable(
  "trade_plans",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    /** The app day it was planned for. */
    day: text("day").notNull(),
    kind: text("kind", { enum: PLAN_KINDS }).notNull().default("live"),
    source: text("source", { enum: LOGGED_SOURCES }).notNull().default("futures"),
    /** The account its trade would be in. */
    accountId: integer("account_id").references(() => tradingAccounts.id),
    instrument: text("instrument"),
    direction: text("direction", { enum: DIRECTIONS }),
    /** Decimal strings, as on trades. */
    entryPrice: text("entry_price"),
    stopPrice: text("stop_price"),
    targetPrice: text("target_price"),
    size: text("size"),
    setupId: integer("setup_id").references(() => setups.id),
    /** "Why I believe in this trade" and "What would cancel the idea". */
    belief: text("belief"),
    cancelIf: text("cancel_if"),
    status: text("status", { enum: PLAN_STATUSES }).notNull().default("watching"),
    /** Why it wasn't filled or was skipped. */
    reason: text("reason"),
    priceAfter: text("price_after", { enum: PRICE_AFTER }),
    /** The trade it became. */
    tradeId: integer("trade_id").references(() => trades.id),
    ...reviewColumns(),
    createdAt: createdAt(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("trade_plans_day_idx").on(t.day), index("trade_plans_trade_idx").on(t.tradeId)],
);

/** The wrap-up of a trading day, one per side of the journal. The plan and mood before it are in trading_sessions. */
export const tradingDays = sqliteTable(
  "trading_days",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    date: text("date").notNull(),
    side: text("side", { enum: TRADING_SIDES }).notNull().default("futures_forex"),
    comment: text("comment"),
    noTradesReason: text("no_trades_reason", { enum: NO_TRADE_REASONS }),
    coach: text("coach", { mode: "json" }).$type<CoachReview>(),
    /** Only here for a review he asked for. The day isn't wrapped up. */
    reviewOnly: integer("review_only", { mode: "boolean" }).notNull().default(false),
    createdAt: createdAt(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [uniqueIndex("trading_days_date_side_unique").on(t.date, t.side)],
);

export const tradeTagLinks = sqliteTable(
  "trade_tag_links",
  {
    tradeId: integer("trade_id")
      .notNull()
      .references(() => trades.id),
    tagId: integer("tag_id")
      .notNull()
      .references(() => tradeTags.id),
  },
  (t) => [primaryKey({ columns: [t.tradeId, t.tagId] })],
);

export const tradeEmotions = sqliteTable(
  "trade_emotions",
  {
    tradeId: integer("trade_id")
      .notNull()
      .references(() => trades.id),
    emotionId: integer("emotion_id")
      .notNull()
      .references(() => emotions.id),
  },
  (t) => [primaryKey({ columns: [t.tradeId, t.emotionId] })],
);

/** Which of its setup's conditions were there when a trade was taken. All of them are written at once, so a trade without a row wasn't checked. */
export const tradeConditions = sqliteTable(
  "trade_conditions",
  {
    tradeId: integer("trade_id").notNull().references(() => trades.id),
    conditionId: integer("condition_id").notNull().references(() => setupConditions.id),
    met: integer("met", { mode: "boolean" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.tradeId, t.conditionId] }), index("trade_conditions_condition_idx").on(t.conditionId)],
);

/** A rule marked on a trade. An active rule with no row hasn't been checked. */
export const ruleResults = sqliteTable(
  "rule_results",
  {
    tradeId: integer("trade_id")
      .notNull()
      .references(() => trades.id),
    ruleId: integer("rule_id")
      .notNull()
      .references(() => tradingRules.id),
    result: text("result", { enum: RULE_RESULTS }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.tradeId, t.ruleId] })],
);

/** A screenshot of a trade, a plan, a day or its session (exactly one), in blob storage: key/thumb.webp and key/full.webp (≤ 1600 px). */
export const tradeScreenshots = sqliteTable(
  "trade_screenshots",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    tradeId: integer("trade_id").references(() => trades.id),
    planId: integer("plan_id").references(() => tradePlans.id),
    dayId: integer("day_id").references(() => tradingDays.id),
    /** Taken before trading, with the session's plan. */
    sessionId: integer("session_id").references(() => tradingSessions.id),
    /** An example of how a setup should look. */
    setupId: integer("setup_id").references(() => setups.id),
    /** Plans only: taken later, to show what price did afterwards. */
    after: integer("after", { mode: "boolean" }).notNull().default(false),
    key: text("key").notNull().unique(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    /** Egor's comment on this screenshot. */
    note: text("note"),
    /** What he drew on it (lib/drawing.ts). The picture itself stays as it was. */
    drawing: text("drawing", { mode: "json" }).$type<Drawing>(),
    createdAt: createdAt(),
  },
  (t) => [
    index("trade_screenshots_trade_idx").on(t.tradeId),
    index("trade_screenshots_plan_idx").on(t.planId),
    index("trade_screenshots_day_idx").on(t.dayId),
    index("trade_screenshots_session_idx").on(t.sessionId),
    index("trade_screenshots_setup_idx").on(t.setupId),
  ],
);

/** Egor's comments on a trade or a plan (exactly one), oldest first. */
export const tradeComments = sqliteTable(
  "trade_comments",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    tradeId: integer("trade_id").references(() => trades.id),
    planId: integer("plan_id").references(() => tradePlans.id),
    body: text("body").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("trade_comments_trade_idx").on(t.tradeId), index("trade_comments_plan_idx").on(t.planId)],
);

// Solana (§10): what the chain says, layer by layer. Transactions are kept as they came, events are
// parsed from them, and positions are built from the events and the corrections. Positions and their
// links can be deleted and built again at any time; each one is a trade, found by its key.

/** Lamports. A JavaScript number holds them exactly up to 9 million SOL. */
const lamports = customType<{ data: bigint; driverData: number | bigint }>({
  dataType: () => "integer",
  toDriver: (value) => value,
  fromDriver: (value) => BigInt(value),
});

/** Raw token amounts and supplies can be larger than SQLite's integers: decimal digits as text. */
const rawAmount = customType<{ data: bigint; driverData: string }>({
  dataType: () => "text",
  toDriver: (value) => value.toString(),
  fromDriver: (value) => BigInt(value),
});

const moment = (name: string) => integer(name, { mode: "timestamp_ms" });

/** A public address, never a key. The one activated last is shown and synced; the others keep their trades. */
export const solanaWallets = sqliteTable("solana_wallets", {
  /** A UUID: position keys start with it. */
  id: text("id").primaryKey(),
  address: text("address").notNull().unique(),
  activatedAt: moment("activated_at").notNull(),
  /** Transactions before this are left out. Null: everything. */
  historyStart: moment("history_start"),
  backfillCursor: text("backfill_cursor"),
  backfillComplete: integer("backfill_complete", { mode: "boolean" }).notNull().default(false),
  newestBlockTime: moment("newest_block_time"),
  lastSuccessAt: moment("last_success_at"),
  lastError: text("last_error"),
  /** A result within this many percent of the SOL put in is a breakeven. */
  breakevenPct: text("breakeven_pct").notNull().default("1"),
  /** A position closes once it holds this little: percent of its largest size, or SOL's worth. */
  dustPct: text("dust_pct").notNull().default("1"),
  dustLamports: lamports("dust_lamports").notNull().default(sql`1000000`),
  createdAt: createdAt(),
});

const walletId = () =>
  text("wallet_id")
    .notNull()
    .references(() => solanaWallets.id);

export const SYNC_KINDS = ["backfill", "incremental"] as const;
export const SYNC_STATUSES = ["running", "ok", "failed"] as const;

export const solanaSyncRuns = sqliteTable(
  "solana_sync_runs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    walletId: walletId(),
    kind: text("kind", { enum: SYNC_KINDS }).notNull(),
    status: text("status", { enum: SYNC_STATUSES }).notNull().default("running"),
    startedAt: moment("started_at").notNull(),
    finishedAt: moment("finished_at"),
    pages: integer("pages").notNull().default(0),
    fetched: integer("fetched").notNull().default(0),
    inserted: integer("inserted").notNull().default(0),
    /** Trades that weren't in the journal before. */
    added: integer("added").notNull().default(0),
    error: text("error"),
  },
  (t) => [index("solana_sync_runs_wallet_idx").on(t.walletId, t.startedAt)],
);

export const PARSE_STATUSES = ["ok", "unsupported", "failed"] as const;

/** Transactions, trimmed to what parsing needs. Only the parse columns ever change. */
export const solanaTransactions = sqliteTable(
  "solana_transactions",
  {
    walletId: walletId(),
    signature: text("signature").notNull(),
    slot: integer("slot").notNull(),
    blockTime: moment("block_time"),
    payload: text("payload", { mode: "json" }).$type<TrimmedTx>().notNull(),
    parseStatus: text("parse_status", { enum: PARSE_STATUSES }).notNull(),
    parseError: text("parse_error"),
    parserVersion: integer("parser_version").notNull(),
    fetchedAt: moment("fetched_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.walletId, t.signature] }), index("solana_transactions_status_idx").on(t.parseStatus)],
);

export const solanaEvents = sqliteTable(
  "solana_events",
  {
    /** Kept when a transaction is parsed again, because corrections name it. */
    id: integer("id").primaryKey({ autoIncrement: true }),
    walletId: walletId(),
    signature: text("signature").notNull(),
    eventIndex: integer("event_index").notNull(),
    slot: integer("slot").notNull(),
    blockTime: moment("block_time").notNull(),
    kind: text("kind", { enum: EVENT_KINDS }).notNull(),
    mint: text("mint"),
    tokenAccount: text("token_account"),
    tokenAmountRaw: rawAmount("token_amount_raw").notNull(),
    tokenDecimals: integer("token_decimals"),
    /** Negative for a buy, positive for a sell. */
    swapSol: lamports("swap_sol").notNull(),
    networkBaseFee: lamports("network_base_fee").notNull(),
    priorityFee: lamports("priority_fee").notNull(),
    tip: lamports("tip").notNull(),
    platformFee: lamports("platform_fee").notNull(),
    rentPaid: lamports("rent_paid").notNull(),
    rentRefunded: lamports("rent_refunded").notNull(),
    venue: text("venue", { enum: VENUES }).notNull(),
    counterparty: text("counterparty"),
    flags: text("flags", { mode: "json" }).$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [
    uniqueIndex("solana_events_signature_idx").on(t.walletId, t.signature, t.eventIndex),
    index("solana_events_mint_idx").on(t.walletId, t.mint, t.slot),
    index("solana_events_kind_idx").on(t.walletId, t.kind, t.blockTime),
  ],
);

export const solanaTokens = sqliteTable("solana_tokens", {
  mint: text("mint").primaryKey(),
  symbol: text("symbol"),
  name: text("name"),
  decimals: integer("decimals"),
  supplyRaw: rawAmount("supply_raw"),
  /** The token's first transaction. */
  chainCreatedAt: moment("chain_created_at"),
  /** Null while there's nothing yet: the next sync asks again. */
  metadataFetchedAt: moment("metadata_fetched_at"),
});

/** Euro for one SOL, by minute. A null rate: nobody traded around then. */
export const solanaRates = sqliteTable("solana_rates", {
  minute: moment("minute").primaryKey(),
  rate: text("rate"),
  fetchedAt: moment("fetched_at").notNull(),
});

export const solanaPositions = sqliteTable(
  "solana_positions",
  {
    positionKey: text("position_key").primaryKey(),
    tradeId: integer("trade_id")
      .notNull()
      .unique()
      .references(() => trades.id),
    walletId: walletId(),
    mint: text("mint").notNull(),
    status: text("status", { enum: POSITION_STATUSES }).notNull(),
    reentryOf: text("reentry_of"),
    openedAt: moment("opened_at").notNull(),
    closedAt: moment("closed_at"),
    holdingSeconds: integer("holding_seconds"),
    buyCount: integer("buy_count").notNull(),
    sellCount: integer("sell_count").notNull(),
    failedCount: integer("failed_count").notNull(),
    qtyBoughtRaw: rawAmount("qty_bought_raw").notNull(),
    qtySoldRaw: rawAmount("qty_sold_raw").notNull(),
    qtyHeldRaw: rawAmount("qty_held_raw").notNull(),
    solIn: lamports("sol_in").notNull(),
    solOut: lamports("sol_out").notNull(),
    basisRemaining: lamports("basis_remaining").notNull(),
    peakCapital: lamports("peak_capital").notNull(),
    /** SOL for a whole token, and the market cap it means. Decimal strings. */
    avgEntryPrice: text("avg_entry_price"),
    avgExitPrice: text("avg_exit_price"),
    entryMcSol: text("entry_mc_sol"),
    exitMcSol: text("exit_mc_sol"),
    feeNetwork: lamports("fee_network").notNull(),
    feePriority: lamports("fee_priority").notNull(),
    feeTip: lamports("fee_tip").notNull(),
    feePlatform: lamports("fee_platform").notNull(),
    feeFailed: lamports("fee_failed").notNull(),
    feesTotal: lamports("fees_total").notNull(),
    grossPnl: lamports("gross_pnl").notNull(),
    netPnl: lamports("net_pnl").notNull(),
    roi: text("roi"),
    /** Null while open, and for tokens that were moved out: they have no result. */
    outcome: text("outcome", { enum: POSITION_OUTCOMES }),
    rentPaid: lamports("rent_paid").notNull(),
    rentRefunded: lamports("rent_refunded").notNull(),
    entryVenue: text("entry_venue", { enum: VENUES }).notNull(),
    tokenAgeAtEntrySeconds: integer("token_age_at_entry_seconds"),
    flags: text("flags", { mode: "json" }).$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [index("solana_positions_mint_idx").on(t.walletId, t.mint)],
);

export const solanaPositionEvents = sqliteTable(
  "solana_position_events",
  {
    positionKey: text("position_key")
      .notNull()
      .references(() => solanaPositions.positionKey, { onDelete: "cascade" }),
    eventId: integer("event_id")
      .notNull()
      .references(() => solanaEvents.id),
    role: text("role", { enum: LINK_ROLES }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.positionKey, t.eventId] }), index("solana_position_events_event_idx").on(t.eventId)],
);

/** Egor's fixes, replayed on every rebuild. Deleting one undoes it. */
export const solanaCorrections = sqliteTable("solana_corrections", {
  id: text("id").primaryKey(),
  walletId: walletId(),
  type: text("type", { enum: CORRECTION_TYPES }).notNull(),
  payload: text("payload", { mode: "json" }).$type<Record<string, unknown>>().notNull(),
  note: text("note"),
  createdAt: createdAt(),
});

// Journal data that only Solana trades have. Tags, emotions, rules, setups, comments, lessons,
// screenshots and reviews are the shared tables'. These name positions by key, so a rebuild never touches them.

/** The old journal's reflection on a trade: the fields the shared tables have no place for. */
export const solanaReflections = sqliteTable("solana_reflections", {
  positionKey: text("position_key").primaryKey(),
  reviewedAt: moment("reviewed_at"),
  grade: text("grade", { enum: ["A", "B", "C", "D", "F"] }),
  /** 1–5, as are the qualities. */
  confidence: integer("confidence"),
  terminal: text("terminal", { enum: ["axiom", "padre", "other"] }),
  planned: integer("planned", { mode: "boolean" }),
  entryReason: text("entry_reason"),
  confirmation: text("confirmation"),
  invalidation: text("invalidation"),
  /** Market caps in SOL, or percent from the entry. */
  plannedTargetMc: text("planned_target_mc"),
  plannedTargetPct: text("planned_target_pct"),
  plannedStopMc: text("planned_stop_mc"),
  plannedStopPct: text("planned_stop_pct"),
  wentWell: text("went_well"),
  wentBadly: text("went_badly"),
  wouldChange: text("would_change"),
  entryQuality: integer("entry_quality"),
  exitQuality: integer("exit_quality"),
  takeAgain: integer("take_again", { mode: "boolean" }),
  outcomeDriver: text("outcome_driver", { enum: ["good_execution", "luck", "poor_execution", "mixed"] }),
  updatedAt: moment("updated_at").notNull(),
});

/** The old journal's weekly and monthly reviews, with their figures as they were frozen. */
export const solanaPeriodReviews = sqliteTable(
  "solana_period_reviews",
  {
    kind: text("kind", { enum: ["week", "month"] }).notNull(),
    /** The Monday or the 1st. */
    start: text("start").notNull(),
    stats: text("stats", { mode: "json" }).$type<Record<string, unknown>>().notNull(),
    statsAt: moment("stats_at").notNull(),
    lessons: text("lessons"),
    patterns: text("patterns"),
    notes: text("notes"),
    updatedAt: moment("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.kind, t.start] })],
);

/** Who SOL came from or went to, as Egor labelled them. */
export const solanaCounterparties = sqliteTable(
  "solana_counterparties",
  {
    walletId: walletId(),
    address: text("address").notNull(),
    label: text("label"),
    kind: text("kind", { enum: ["cashback", "deposit", "withdrawal", "ignore"] }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.walletId, t.address] })],
);

/** Cashback shared out over positions. Never part of a trade's result. */
export const solanaAllocations = sqliteTable(
  "solana_allocations",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    eventId: integer("event_id")
      .notNull()
      .references(() => solanaEvents.id),
    positionKey: text("position_key").notNull(),
    amount: lamports("amount").notNull(),
    method: text("method", { enum: ["fee_prorata", "even", "manual"] }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("solana_allocations_event_idx").on(t.eventId), index("solana_allocations_position_idx").on(t.positionKey)],
);

/** What the Chrome extension saw when Egor pressed buy. Matched to a position again on every rebuild. */
export const solanaCaptures = sqliteTable(
  "solana_captures",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    walletId: walletId(),
    /** The extension's own id: a capture sent twice is stored once. */
    clientId: text("client_id").notNull().unique(),
    mint: text("mint").notNull(),
    capturedAt: moment("captured_at").notNull(),
    source: text("source").notNull(),
    strategy: text("strategy"),
    decisionMs: integer("decision_ms"),
    typedAmount: lamports("typed_amount"),
    stats: text("stats", { mode: "json" }).$type<Capture["stats"]>().notNull(),
    ignoredWarnings: text("ignored_warnings", { mode: "json" }).$type<Capture["ignoredWarnings"]>().notNull(),
    matchedPost: text("matched_post", { mode: "json" }).$type<Capture["matchedPost"]>(),
    recap: text("recap", { mode: "json" }).$type<Capture["recap"]>(),
    /** [seconds since the page opened, price]. */
    pricePath: text("price_path", { mode: "json" }).$type<Capture["path"]>(),
    positionKey: text("position_key"),
    /** Its screenshot, which is on the trade while the capture is matched to one. */
    shotKey: text("shot_key"),
    shotWidth: integer("shot_width"),
    shotHeight: integer("shot_height"),
    createdAt: createdAt(),
  },
  (t) => [index("solana_captures_mint_idx").on(t.walletId, t.mint)],
);

/** Tokens Egor looked at in the extension and left alone. */
export const solanaPasses = sqliteTable("solana_passes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  clientId: text("client_id").notNull().unique(),
  mint: text("mint").notNull(),
  passedAt: moment("passed_at").notNull(),
  strategy: text("strategy"),
  stats: text("stats", { mode: "json" }).$type<Pass["stats"]>().notNull(),
  createdAt: createdAt(),
});

/** The Chrome extension's settings, which it keeps in step both ways. One row. */
export const extensionSettings = sqliteTable("extension_settings", {
  id: integer("id").primaryKey(),
  config: text("config", { mode: "json" }).$type<StoredConfig>().notNull(),
  /** Goes up by one with every save that changed something. */
  version: integer("version").notNull().default(1),
  pulledAt: moment("pulled_at"),
  updatedAt: moment("updated_at").notNull(),
});

/** The Top 3 of a day, in order. Chosen on the cockpit, or by Claude when he asks. */
export const topTasks = sqliteTable(
  "top_tasks",
  {
    date: text("date").notNull(),
    taskId: integer("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
  },
  (t) => [primaryKey({ columns: [t.date, t.taskId] })],
);

/** Egor's own lists of money (Personal, Trading, a side project). Every entry is in one. */
export const moneyLists = sqliteTable("money_lists", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  colour: text("colour", { enum: TONES }).notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  /** Its entries are part of the profit, unless one says otherwise. */
  countsAsProfit: integer("counts_as_profit", { mode: "boolean" }).notNull().default(false),
  /** Hidden from the pickers; its entries still count. */
  archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
  createdAt: createdAt(),
});

/** What expenses are for. The usual ones come with the app, the others were added by Claude. */
export const moneyCategories = sqliteTable("money_categories", {
  key: text("key").primaryKey(),
  name: text("name").notNull(),
  /** What goes in it, for Claude. */
  help: text("help").notNull(),
  icon: text("icon", { enum: CATEGORY_ICONS }).notNull(),
  tone: text("tone", { enum: TONES }).notNull().default("slate"),
  sortOrder: integer("sort_order").notNull(),
  /** Gone from the pickers. Nothing is in it any more. */
  archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
  createdAt: createdAt(),
});

/** An expense that comes back. On its renewal day it's added to money_entries and moves on to the next one. */
export const subscriptions = sqliteTable(
  "subscriptions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    listId: integer("list_id")
      .notNull()
      .references(() => moneyLists.id),
    amountMinor: integer("amount_minor").notNull(),
    currency: text("currency", { enum: CURRENCIES }).notNull().default(HOME_CURRENCY),
    cadence: text("cadence", { enum: CADENCES }).notNull(),
    nextRenewal: text("next_renewal").notNull(),
    /** The day of the month it was entered with: the 31st comes back after a short month. */
    anchorDay: integer("anchor_day").notNull(),
    /** One notification before it renews: settings.renewalDays. */
    remind: integer("remind", { mode: "boolean" }).notNull().default(true),
    createdAt: createdAt(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("subscriptions_renewal_idx").on(t.nextRenewal)],
);

/** Payments that come back but aren't subscriptions: Egor said so, and they aren't suggested again. */
export const subscriptionRefusals = sqliteTable("subscription_refusals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  amountMinor: integer("amount_minor").notNull(),
  currency: text("currency", { enum: CURRENCIES }).notNull(),
  createdAt: createdAt(),
});

/** How an amount is divided, e.g. a payout into tax, savings and spending. In euro. */
export const splitGroups = sqliteTable("split_groups", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  parts: text("parts", { mode: "json" }).$type<SplitPart[]>().notNull(),
  /** When Egor last picked it: the calculator opens on the latest. */
  usedAt: integer("used_at", { mode: "timestamp_ms" }),
  /** Gone from the pickers. What was split with it stays. */
  archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
  createdAt: createdAt(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

/** Amounts that were split and kept. Nothing here is part of money_entries, so no total of Money changes. */
export const savedSplits = sqliteTable(
  "saved_splits",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    groupId: integer("group_id")
      .notNull()
      .references(() => splitGroups.id),
    amountMinor: integer("amount_minor").notNull(),
    /** The app day it was kept on. */
    date: text("date").notNull(),
    /** What each part got, as the group was then. */
    parts: text("parts", { mode: "json" }).$type<PartAmount[]>().notNull(),
    leftMinor: integer("left_minor").notNull(),
    createdAt: createdAt(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("saved_splits_date_idx").on(t.date)],
);

/** The latest copy of the economic calendar's weekly export, in one row. */
export const newsFeed = sqliteTable("news_feed", {
  id: integer("id").primaryKey(),
  events: text("events", { mode: "json" }).$type<NewsEvent[]>().notNull(),
  fetchedAt: integer("fetched_at", { mode: "timestamp_ms" }).notNull(),
});

/** The latest daily exchange rates, in one row: what one euro buys. */
export const fxRates = sqliteTable("fx_rates", {
  id: integer("id").primaryKey(),
  /** The day they're for, which stays Friday's over a weekend. */
  date: text("date").notNull(),
  rates: text("rates", { mode: "json" }).$type<DailyRates["rates"]>().notNull(),
  fetchedAt: integer("fetched_at", { mode: "timestamp_ms" }).notNull(),
});

/** A screenshot of a banking app, until its payments are written down (read_money). */
export const moneyShots = sqliteTable("money_shots", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  /** Its key in image storage. null once the image is deleted. */
  photoKey: text("photo_key"),
  createdAt: createdAt(),
  /** Read, or deleted by Egor: the image goes. */
  closedAt: integer("closed_at", { mode: "timestamp_ms" }),
});

export const moneyEntries = sqliteTable(
  "money_entries",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    listId: integer("list_id")
      .notNull()
      .references(() => moneyLists.id),
    kind: text("kind", { enum: MONEY_KINDS }).notNull(),
    /** In cents, always above zero: kind says which way it went. */
    amountMinor: integer("amount_minor").notNull(),
    currency: text("currency", { enum: CURRENCIES }).notNull().default(HOME_CURRENCY),
    /** The app day it belongs to. */
    date: text("date").notNull(),
    note: text("note").notNull().default(""),
    /** What an expense was for: a key of money_categories. null: nobody has said, or money that came in. */
    category: text("category"),
    /** Part of the profit or not. null: as its list says. */
    profit: integer("profit", { mode: "boolean" }),
    /** Who said so. Claude never changes what Egor said. */
    profitBy: text("profit_by", { enum: PROFIT_BY }),
    /** The subscription that added it. */
    subscriptionId: integer("subscription_id").references(() => subscriptions.id),
    /** The screenshot it was read from. */
    shotId: integer("shot_id").references(() => moneyShots.id),
    createdAt: createdAt(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("money_entries_date_idx").on(t.date), index("money_entries_list_idx").on(t.listId, t.date)],
);

/** A goal for a year or a month (§11). Its progress is never stored: it's worked out from what its source has logged. */
export const goals = sqliteTable(
  "goals",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    /** "2026", "2026-12", or from one month to another: "2026-12/2029-06". */
    period: text("period").notNull(),
    /** What fills it. Something it names may be deleted later: then it no longer counts. */
    source: text("source", { mode: "json" }).$type<GoalSource>().notNull(),
    /** Counted things, or minor units of money. null: all of its tasks. */
    target: integer("target"),
    /** The bigger goal it's part of: a year's or a long one. */
    yearGoalId: integer("year_goal_id").references((): AnySQLiteColumn => goals.id),
    /** When its time is over the next one is added, with the same source and target. That one repeats then, and this one stops. */
    repeats: integer("repeats", { mode: "boolean" }).notNull().default(false),
    /** When Egor first saw on the Money page that it was reached: the background answers once. */
    seenReachedAt: integer("seen_reached_at", { mode: "timestamp_ms" }),
    /** For a goal made of its own steps: the day Egor said it was reached. The others work it out. */
    reachedOn: text("reached_on"),
    /** The first of the current month's goals is the one on Today. */
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("goals_period_idx").on(t.period)],
);

/** The steps of a long goal that isn't a number. The screens call them steps; GoalStep is something else. */
export const goalMilestones = sqliteTable(
  "goal_milestones",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    goalId: integer("goal_id")
      .notNull()
      .references(() => goals.id),
    name: text("name").notNull(),
    /** "2027-09": when he means to have done it. */
    byMonth: text("by_month"),
    /** The app day it was ticked. */
    doneOn: text("done_on"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("goal_milestones_goal_idx").on(t.goalId)],
);

/** Days Egor counts down to. */
export const countdowns = sqliteTable("countdowns", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  /** The date as he gave it. A yearly one comes back on it. */
  date: text("date").notNull(),
  /** "18:30" in Dublin. null: the start of the day. */
  time: text("time"),
  format: text("format", { enum: COUNTDOWN_FORMATS }).notNull().default("days"),
  onCockpit: integer("on_cockpit", { mode: "boolean" }).notNull().default(false),
  /** It moves to the top of the cockpit this many days before. null: never. */
  nearDays: integer("near_days").default(DEFAULT_NEAR),
  yearly: integer("yearly", { mode: "boolean" }).notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
});

/** What's on its way to Egor. 17TRACK follows those with a number, and the rest are by hand. */
export const parcels = sqliteTable("parcels", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  /** Never in a log or an error report: whoever has it can follow the parcel. */
  number: text("number"),
  /** 17TRACK's key for the courier. null: not known yet. */
  courier: integer("courier"),
  courierName: text("courier_name").notNull().default(""),
  courierUrl: text("courier_url"),
  tracking: text("tracking", { enum: PARCEL_TRACKING }).notNull(),
  issue: text("issue", { enum: PARCEL_ISSUES }),
  /** What the courier says. arrivedAt goes before it. */
  status: text("status", { enum: PARCEL_STATUSES }).notNull().default("waiting"),
  subStatus: text("sub_status"),
  /** When the app learnt of the status. */
  statusAt: integer("status_at", { mode: "timestamp_ms" }).notNull(),
  /** The courier's estimate, as its own calendar has it. */
  expectedFrom: text("expected_from"),
  expectedTo: text("expected_to"),
  /** The day Egor typed in. A new estimate from the courier clears it. */
  ownDate: text("own_date"),
  /** The newest first. */
  events: text("events", { mode: "json" }).$type<ParcelEvent[]>().notNull().default([]),
  registeredAt: integer("registered_at", { mode: "timestamp_ms" }),
  checkedAt: integer("checked_at", { mode: "timestamp_ms" }),
  /** When Egor said it's here, whatever the courier says. */
  arrivedAt: integer("arrived_at", { mode: "timestamp_ms" }),
  createdAt: createdAt(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
});

/** A weekly, monthly or quarterly review Egor went through (§11). Its figures are never stored: they're worked out from the logs. */
export const reviews = sqliteTable(
  "reviews",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    kind: text("kind", { enum: REVIEW_KINDS }).notNull(),
    /** The week's first day, "2026-12", or the quarter it plans: "2027-Q1". */
    period: text("period").notNull(),
    /** Monthly: the one thing to change next month. */
    change: text("change").notNull().default(""),
    /** Weekly: the tasks he put on a day of the next week. */
    plan: text("plan", { mode: "json" }).$type<PlannedTask[]>().notNull().default([]),
    /** Quarterly: when the last answer came. null: under way. The others are done once they're saved. */
    finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [uniqueIndex("reviews_period_idx").on(t.kind, t.period)],
);

/** What Claude asks in the quarterly review, in order. */
export const reviewQuestions = sqliteTable("review_questions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  text: text("text").notNull(),
  /** Asked once for each goal. */
  perGoal: integer("per_goal", { mode: "boolean" }).notNull().default(false),
  position: integer("position").notNull(),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  createdAt: createdAt(),
});

/** An answer in a quarterly review, with the question as it was asked: changing a question never changes an old review. */
export const reviewAnswers = sqliteTable(
  "review_answers",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    reviewId: integer("review_id")
      .notNull()
      .references(() => reviews.id, { onDelete: "cascade" }),
    questionId: integer("question_id")
      .notNull()
      .references(() => reviewQuestions.id),
    question: text("question").notNull(),
    position: integer("position").notNull(),
    /** For a question asked of each goal: which one, with its name, period and figure at the time. */
    goalId: integer("goal_id").references(() => goals.id),
    goalName: text("goal_name"),
    goalPeriod: text("goal_period"),
    goalFigure: text("goal_figure"),
    answer: text("answer").notNull(),
    createdAt: createdAt(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("review_answers_review_idx").on(t.reviewId)],
);

/** What Egor sorts his ideas into. */
export const ideaCategories = sqliteTable("idea_categories", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  tone: text("tone", { enum: TONES }).notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
});

/** Ideas, lessons and memories (Brain, §12). Searched through brain_fts and brain_trigrams, which services/brain-index.ts keeps up to date. */
export const brainItems = sqliteTable(
  "brain_items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    kind: text("kind", { enum: BRAIN_KINDS }).notNull(),
    /** One sentence. Empty while a draft waits to be written. */
    text: text("text").notNull(),
    note: text("note").notNull().default(""),
    /** Suggested, and not Egor's until he keeps it. It isn't listed, searched or shown on Today. */
    draft: integer("draft", { mode: "boolean" }).notNull().default(false),
    /** null: Egor. Otherwise "claude" or the model that did, until he rewrites it. */
    writtenBy: text("written_by"),
    /** Where it came from. The record may be gone later. */
    sourceType: text("source_type", { enum: BRAIN_SOURCES }),
    sourceId: integer("source_id"),
    /** An idea's next steps and suggested tasks, kept apart from Egor's own words. */
    expansion: text("expansion", { mode: "json" }).$type<Expansion>(),
    /** Ideas only, and one at most. null: none. */
    categoryId: integer("category_id").references(() => ideaCategories.id),
    /** Ideas only: the task it was made into. When that is done, so is the idea. */
    taskId: integer("task_id").references(() => tasks.id, { onDelete: "set null" }),
    doneAt: integer("done_at", { mode: "timestamp_ms" }),
    /** Lessons: the last day it was the one on Today, and how often Egor said it still holds. */
    lastShownOn: text("last_shown_on"),
    stillTrueOn: text("still_true_on"),
    stillTrueCount: integer("still_true_count").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("brain_items_kind_idx").on(t.kind), index("brain_items_source_idx").on(t.sourceType, t.sourceId)],
);

/** A YouTube playlist Egor learns trading from. The one chosen last is the one he's on; the others keep their place. */
export const learnPlaylists = sqliteTable("learn_playlists", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  youtubeId: text("youtube_id").notNull().unique(),
  /** Empty until it's known. */
  title: text("title").notNull().default(""),
  chosenAt: integer("chosen_at", { mode: "timestamp_ms" }).notNull(),
  /** When its videos last came in. Null: they haven't yet. */
  syncedAt: integer("synced_at", { mode: "timestamp_ms" }),
});

export const learnVideos = sqliteTable(
  "learn_videos",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    playlistId: integer("playlist_id").notNull().references(() => learnPlaylists.id),
    youtubeId: text("youtube_id").notNull(),
    title: text("title").notNull(),
    /** Its place in the playlist, from 1. */
    position: integer("position").notNull(),
    watchedAt: integer("watched_at", { mode: "timestamp_ms" }),
    /** What he took from it: a lesson in Brain, and a rule on the list his trades are marked by. */
    brainItemId: integer("brain_item_id").references(() => brainItems.id, { onDelete: "set null" }),
    ruleId: integer("rule_id").references(() => tradingRules.id, { onDelete: "set null" }),
    /** It has left the playlist. Its notes stay. */
    removed: integer("removed", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [uniqueIndex("learn_videos_unique").on(t.playlistId, t.youtubeId)],
);

/** A MetaTrader 5 account that was in touch, and the journal's account its trades go to. */
export const mt5Accounts = sqliteTable(
  "mt5_accounts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    login: text("login").notNull(),
    server: text("server").notNull(),
    currency: text("currency").notNull(),
    /** Only a real one's trades are kept. */
    mode: text("mode", { enum: ["real", "demo", "contest"] }).notNull(),
    accountId: integer("account_id").references(() => tradingAccounts.id),
    lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [uniqueIndex("mt5_accounts_unique").on(t.login, t.server)],
);

/** Which trade a MetaTrader position became, so it never comes in twice, also after he removed it. */
export const mt5Positions = sqliteTable(
  "mt5_positions",
  {
    mt5AccountId: integer("mt5_account_id").notNull().references(() => mt5Accounts.id),
    position: text("position").notNull(),
    tradeId: integer("trade_id").notNull().references(() => trades.id),
  },
  (t) => [primaryKey({ columns: [t.mt5AccountId, t.position] }), index("mt5_positions_trade_idx").on(t.tradeId)],
);

/** The market around a forex trade (lib/candles.ts). A trade whose times changed has another key, so it's fetched again. */
export const tradeCandles = sqliteTable("trade_candles", {
  tradeId: integer("trade_id").primaryKey().references(() => trades.id),
  key: text("key").notNull(),
  candles: text("candles", { mode: "json" }).$type<Candle[]>().notNull(),
  tries: integer("tries").notNull(),
  triedAt: integer("tried_at", { mode: "timestamp_ms" }).notNull(),
  /** Null: the feed hadn't got them yet. */
  fetchedAt: integer("fetched_at", { mode: "timestamp_ms" }),
});

/** A note at a moment of a video. What he took from the whole of it is a lesson in Brain. */
export const learnMoments = sqliteTable(
  "learn_moments",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    videoId: integer("video_id").notNull().references(() => learnVideos.id),
    atSeconds: integer("at_seconds").notNull(),
    text: text("text").notNull(),
    createdAt: createdAt(),
    /** Removed. Undo brings it back. */
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("learn_moments_video_idx").on(t.videoId)],
);

/** Two records that belong together, whatever they are. The first is the one that sorts first, so a pair is there once. */
export const recordLinks = sqliteTable(
  "record_links",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    aType: text("a_type", { enum: RECORD_TYPES }).notNull(),
    aId: integer("a_id").notNull(),
    bType: text("b_type", { enum: RECORD_TYPES }).notNull(),
    bId: integer("b_id").notNull(),
    /** removed: kept, so the same link isn't suggested again. */
    status: text("status", { enum: ["kept", "suggested", "removed"] }).notNull(),
    /** Why, in a line, when it was suggested. */
    reason: text("reason"),
    /** null: Egor. */
    writtenBy: text("written_by"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("record_links_pair_idx").on(t.aType, t.aId, t.bType, t.bId), index("record_links_b_idx").on(t.bType, t.bId)],
);

/** What Apple Health sent for a day. A figure that wasn't sent stays null. */
export const healthDays = sqliteTable("health_days", {
  date: text("date").primaryKey(),
  steps: integer("steps"),
  /** Minutes asleep the night before. */
  sleepMinutes: integer("sleep_minutes"),
  workouts: integer("workouts"),
  mindfulMinutes: integer("mindful_minutes"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export const activityLog = sqliteTable("activity_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  at: integer("at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch('subsec') * 1000)`),
  source: text("source", { enum: ["api", "mcp", "caldav"] }).notNull(),
  tokenId: integer("token_id")
    .notNull()
    .references(() => apiTokens.id),
  action: text("action").notNull(),
  entity: text("entity", { enum: ["habit", "task", "settings", "class", "calendar", "mood", "inbox", "ai_job", "energy", "focus", "sleep", "trade", "trading_session", "trading_list", "trade_plan", "trading_day", "top3", "journal", "money", "solana", "grade", "goal", "media", "reading", "practice", "review", "person", "brain", "link", "learning", "countdown", "perfume", "parcel"] }).notNull(),
  // null when one action covers several rows, e.g. a bulk import.
  entityId: integer("entity_id"),
  summary: text("summary").notNull(),
});

export type Habit = typeof habits.$inferSelect;
export type HabitLog = typeof habitLogs.$inferSelect;
export type HabitSlip = typeof habitSlips.$inferSelect;
export type List = typeof lists.$inferSelect;
export type Task = typeof tasks.$inferSelect;
export type TaskSeries = typeof taskSeries.$inferSelect;
export type Template = typeof templates.$inferSelect;
export type ClassSeries = typeof classSeries.$inferSelect;
export type ClassLink = typeof classLinks.$inferSelect;
export type ExternalCalendar = typeof externalCalendars.$inferSelect;
export type Settings = typeof settings.$inferSelect;
export type Passkey = typeof passkeys.$inferSelect;
export type ApiToken = typeof apiTokens.$inferSelect;
export type Activity = typeof activityLog.$inferSelect;
export type InboxItem = typeof inboxItems.$inferSelect;
export type AiJob = typeof aiJobs.$inferSelect;
export type Goal = typeof goals.$inferSelect;
export type IdeaCategory = typeof ideaCategories.$inferSelect;
export type Countdown = typeof countdowns.$inferSelect;
export type GoalMilestone = typeof goalMilestones.$inferSelect;
export type HealthDay = typeof healthDays.$inferSelect;
export type MoneyList = typeof moneyLists.$inferSelect;
export type MoneyShot = typeof moneyShots.$inferSelect;
export type MoneyEntry = typeof moneyEntries.$inferSelect;
export type Subscription = typeof subscriptions.$inferSelect;
export type Trade = typeof trades.$inferSelect;
export type SolanaWallet = typeof solanaWallets.$inferSelect;
export type SolanaEvent = typeof solanaEvents.$inferSelect;
export type SolanaCapture = typeof solanaCaptures.$inferSelect;
export type SolanaPosition = typeof solanaPositions.$inferSelect;
export type PropAccountRow = typeof propAccounts.$inferSelect;
export type MediaItem = typeof mediaItems.$inferSelect;
export type MediaScene = typeof mediaScenes.$inferSelect;
export type MediaCollection = typeof mediaCollections.$inferSelect;
export type MediaPage = typeof mediaPages.$inferSelect;
export type Perfume = typeof perfumes.$inferSelect;
export type Person = typeof people.$inferSelect;
export type ReadingLog = typeof readingLogs.$inferSelect;
export type Assessment = typeof assessments.$inferSelect;
export type TradePlan = typeof tradePlans.$inferSelect;
export type PracticeAttempt = typeof practiceAttempts.$inferSelect;
export type PracticeStage = typeof practiceStages.$inferSelect;
export type PracticePayout = typeof practicePayouts.$inferSelect;
export type TradingDay = typeof tradingDays.$inferSelect;
export type TradingSession = typeof tradingSessions.$inferSelect;
export type CsvTemplate = typeof csvTemplates.$inferSelect;
export type Review = typeof reviews.$inferSelect;
export type ReviewQuestion = typeof reviewQuestions.$inferSelect;
export type ReviewAnswer = typeof reviewAnswers.$inferSelect;
export type Parcel = typeof parcels.$inferSelect;
export type BrainItem = typeof brainItems.$inferSelect;
export type RecordLink = typeof recordLinks.$inferSelect;
