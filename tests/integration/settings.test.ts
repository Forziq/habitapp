import { DEFAULT_NEWS_FILTER } from "@/lib/news";
import { DEFAULT_POSITION_SIZING } from "@/lib/position-size";
import { DEFAULT_CALM_SETTINGS } from "@/lib/trading-calm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, settings, users } from "@/db/schema";
import { settingsFor } from "@/server/services/settings";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

beforeEach(() => {
  freshDb();
  const owner = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get();
  settingsFor(owner.id);
  getDb().update(settings).set({ calendarToken: "secret-feed-token" }).run();
});
afterEach(() => freshDb());

describe("settings through the API", () => {
  it("returns the defaults and never the calendar token", async () => {
    const { status, body } = await rest("GET", "/settings", { token: newToken("read") });
    expect(status).toBe(200);
    expect(body.settings).toEqual({
      dayEndHour: 4,
      morningTime: "08:00",
      morningOn: true,
      accent: "#0369a1",
      accentSlots: [],
      theme: "system",
      darkStyle: "graphite",
      motion: "full",
      pageMotion: "glide",
      weekStart: "monday",
      ideaSort: "newest",
      calendarBirthdays: true,
      calendarCountdowns: true,
      habitsInReminders: false,
      streakAlertOn: true,
      streakAlertTime: "22:30",
      reviewOn: true,
      reviewDay: 6,
      reviewTime: "19:00",
      parcelsOn: true,
      allDayTime: "09:00",
      renewalDays: 2,
      birthdaysOn: true,
      birthdayDays: 14,
      dailyLimitOn: true,
      dailyLimit: 3,
      quietOn: true,
      quietFrom: "22:00",
      quietUntil: "08:00",
      tradingOpenTime: "14:30",
      tradingMode: "paper",
      tradingSide: "futures_forex",
      newsFilter: DEFAULT_NEWS_FILTER,
      positionSizing: DEFAULT_POSITION_SIZING,
      ...DEFAULT_CALM_SETTINGS,
      sleepFallAsleepMin: 15,
    });
  });

  it("no longer takes the evening summary", async () => {
    const { status } = await rest("PATCH", "/settings", { token: newToken("write"), body: { eveningOn: true } });
    expect(status).toBe(400);
  });

  it("changes only the given fields and logs the change", async () => {
    const { status, body } = await rest("PATCH", "/settings", {
      token: newToken("write"),
      body: { theme: "dark", darkStyle: "black", motion: "calm" },
    });
    expect(status).toBe(200);
    expect(body.settings).toMatchObject({ theme: "dark", darkStyle: "black", motion: "calm", dayEndHour: 4 });
    expect(getDb().select().from(settings).get()?.calendarToken).toBe("secret-feed-token");
    expect(getDb().select().from(activityLog).all()).toMatchObject([
      { source: "api", action: "update", entity: "settings", entityId: null, summary: "Changed settings: theme, darkStyle, motion" },
    ]);
  });

  it("refuses a read-only token, unknown fields and bad values", async () => {
    expect((await rest("PATCH", "/settings", { token: newToken("read"), body: { theme: "dark" } })).status).toBe(403);
    const write = newToken("write");
    expect((await rest("PATCH", "/settings", { token: write, body: { calendarToken: "x" } })).status).toBe(400);
    expect((await rest("PATCH", "/settings", { token: write, body: { theme: "sepia" } })).status).toBe(400);
  });

  it("works as an MCP tool", async () => {
    const client = await mcpClient(newToken("write"));
    await client.callTool({ name: "update_settings", arguments: { weekStart: "sunday" } });
    expect(getDb().select().from(settings).get()?.weekStart).toBe("sunday");
  });
});
