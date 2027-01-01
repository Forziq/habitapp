import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as extConfig } from "@/app/api/ext/config/route";
import { GET as widget } from "@/app/api/widget/countdowns/route";
import { getDb } from "@/db/client";
import { activityLog, settings, users } from "@/db/schema";
import { handleDav } from "@/server/dav/handler";
import * as countdowns from "@/server/services/countdowns";
import { createWidgetToken, listTokens, listWidgetTokens, revokeToken } from "@/server/services/tokens";
import { freshDb, mcpClient, mcpRaw, newToken, rest } from "./helpers";

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-23T12:00:00Z"), toFake: ["Date"] });
  freshDb();
  const { id } = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get();
  getDb().insert(settings).values({ userId: id }).run();
  return () => void vi.useRealTimers();
});

const add = (name: string, date: string, more: Partial<countdowns.CountdownInput> = {}) => countdowns.createCountdown({ name, date, ...more });
const names = (list: { name: string }[]) => list.map(({ name }) => name);

describe("countdowns", () => {
  it("start with a week's notice, not on Today, and are kept in his order", () => {
    const one = add("Exam", "2027-01-11");
    expect(one).toMatchObject({ format: "days", onCockpit: false, nearDays: 7, yearly: false, time: null, daysLeft: 19, state: "coming" });
    add("Flight", "2027-01-05", { time: "06:15" });
    countdowns.reorderCountdowns([2, 1]);
    expect(names(countdowns.listCountdowns())).toEqual(["Flight", "Exam"]);
    expect(() => add("Gone", "2026-12-01")).toThrow("over");
    expect(add("Birthday", "2000-08-01", { yearly: true }).next).toBe("2027-08-01");
  });

  it("have room for three on Today, and those that are over don't take a place", () => {
    for (const day of ["24", "25", "26"]) add(day, `2026-12-${day}`, { onCockpit: true });
    const fourth = add("Fourth", "2027-02-01");
    expect(() => countdowns.updateCountdown(fourth.id, { onCockpit: true })).toThrow("Today has 3 countdowns already. Take one off first: 24, 25, 26.");
    vi.setSystemTime(new Date("2026-12-25T12:00:00Z"));
    expect(countdowns.updateCountdown(fourth.id, { onCockpit: true }).onCockpit).toBe(true);
    // The one from yesterday would be a fourth again.
    expect(() => countdowns.updateCountdown(1, { date: "2027-03-01" })).toThrow("already");
    // A name can always be changed.
    expect(countdowns.updateCountdown(1, { name: "The 24th" }).name).toBe("The 24th");
  });

  it("move to the top of Today near their date, and leave it the day after", () => {
    add("Far", "2027-02-01", { onCockpit: true });
    add("Never", "2026-12-24", { onCockpit: true, nearDays: null });
    add("Soon", "2026-12-28", { onCockpit: true });
    add("Not shown", "2026-12-24");
    const shown = () => {
      const { near, others } = countdowns.cockpitCountdowns();
      return [names(near), names(others)];
    };
    expect(shown()).toEqual([["Soon"], ["Far", "Never"]]);
    // The app's day ends at 04:00.
    vi.setSystemTime(new Date("2026-12-29T03:30:00Z"));
    expect(shown()).toEqual([["Soon"], ["Far"]]);
    vi.setSystemTime(new Date("2026-12-29T04:30:00Z"));
    expect(shown()).toEqual([[], ["Far"]]);
  });

  it("come back after a deletion, without a place on Today when it was taken", () => {
    const first = add("A", "2027-01-01", { onCockpit: true });
    countdowns.deleteCountdown(first.id);
    expect(countdowns.listCountdowns()).toEqual([]);
    countdowns.restoreCountdown(first.id);
    expect(countdowns.listCountdowns()[0].onCockpit).toBe(true);
    countdowns.deleteCountdown(first.id);
    for (const name of ["B", "C", "D"]) add(name, "2027-01-02", { onCockpit: true });
    countdowns.restoreCountdown(first.id);
    expect(countdowns.listCountdowns().find((one) => one.name === "A")!.onCockpit).toBe(false);
  });

  it("work through REST and MCP, and are logged", async () => {
    const token = newToken("write");
    const { countdown } = (await rest("POST", "/countdowns", { token, body: { name: "Exam", date: "2027-01-11", format: "months" } })).body;
    const client = await mcpClient(token);
    await client.callTool({ name: "update_countdown", arguments: { id: countdown.id, onCockpit: true } });
    expect((await rest("GET", "/countdowns", { token })).body.countdowns).toMatchObject([{ name: "Exam", next: "2027-01-11", daysLeft: 19, onCockpit: true }]);
    expect((await rest("DELETE", `/countdowns/${countdown.id}`, { token })).body).toEqual({ deleted: true });
    expect(getDb().select().from(activityLog).all().map((row) => [row.entity, row.summary])).toEqual([["countdown", "Added the countdown “Exam” (2027-01-11)"], ["countdown", "Changed the countdown “Exam” (2027-01-11)"], ["countdown", "Deleted a countdown"]]);
  });
});

describe("the widget", () => {
  const ask = async (authorization: string) => {
    const response = await widget(new Request("http://localhost/api/widget/countdowns", { headers: { authorization } }));
    return { status: response.status, body: await response.json() };
  };

  it("is told names, dates, times, formats, where each ring starts and the look, the nearest first, and nothing else", async () => {
    add("Later", "2027-02-01", { onCockpit: true });
    add("Birthday", "2000-01-02", { yearly: true, format: "months" });
    add("Flight", "2026-12-24", { time: "06:15", format: "live" });
    const { token } = createWidgetToken();
    const today = new Date().toISOString().slice(0, 10);
    getDb().update(settings).set({ accent: "#0369a1", theme: "dark", darkStyle: "black" }).run();
    expect(await ask(`Bearer ${token}`)).toEqual({
      status: 200,
      body: { countdowns: [{ name: "Flight", date: "2026-12-24", time: "06:15", format: "live", since: today }, { name: "Birthday", date: "2027-01-02", time: null, format: "months", since: today }, { name: "Later", date: "2027-02-01", time: null, format: "days", since: today }], theme: "dark", darkStyle: "black", accent: { light: "#0369a1", dark: "#3cc8ff" } },
    });
    vi.setSystemTime(new Date("2026-12-25T12:00:00Z"));
    expect(names((await ask(`Bearer ${token}`)).body.countdowns)).toEqual(["Birthday", "Later"]);
    // Once a yearly one has been, its ring starts from there.
    vi.setSystemTime(new Date("2027-03-01T12:00:00Z"));
    expect((await ask(`Bearer ${token}`)).body.countdowns).toMatchObject([{ name: "Birthday", date: "2028-01-02", since: "2027-01-02" }]);
  });

  it("has a token that works there and nowhere else", async () => {
    const { token } = createWidgetToken();
    expect((await rest("GET", "/countdowns", { token })).status).toBe(401);
    expect((await rest("GET", "/today", { token })).status).toBe(401);
    expect((await mcpRaw("POST", { authorization: `Bearer ${token}` })).status).toBe(401);
    expect((await extConfig(new Request("http://localhost/api/ext/config", { headers: { authorization: `Bearer ${token}` } }))).status).toBe(401);
    const dav = await handleDav(new Request("http://localhost/dav/", { method: "PROPFIND", headers: { authorization: `Basic ${Buffer.from(`habit:${token}`).toString("base64")}` } }));
    expect(dav.status).toBe(401);
    // And the other way round.
    for (const other of [newToken("read"), newToken("write"), "", "countdowns_nothing"]) expect((await ask(`Bearer ${other}`)).status).toBe(401);
    expect(listTokens().some((one) => one.name === "Countdown widget")).toBe(false);
  });

  it("comes as a script with its own token, which can be revoked by itself", async () => {
    const [first, second] = [countdowns.countdownScript("http://localhost:3000").script, countdowns.countdownScript("http://localhost:3000").script];
    const tokenIn = (script: string) => /const TOKEN = "(countdowns_[A-Za-z0-9_-]{43})";/.exec(script)![1];
    expect(first).not.toContain("PASTE_TOKEN_HERE");
    expect(first).toContain('const BASE_URL = "http://localhost:3000";');
    expect(tokenIn(first)).not.toBe(tokenIn(second));
    expect(listWidgetTokens()).toHaveLength(2);
    revokeToken(listWidgetTokens()[1].id);
    expect([(await ask(`Bearer ${tokenIn(first)}`)).status, (await ask(`Bearer ${tokenIn(second)}`)).status]).toEqual([401, 200]);
  });
});
