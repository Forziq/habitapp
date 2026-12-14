import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, classExceptions, classSeries, settings, users } from "@/db/schema";
import { GET as feed } from "@/app/cal/[file]/route";
import { cancelClass, classesBetween, createClass, editClass, importTimetable, importTimetableText, listSeries, nextClass, previewTimetable, removeClass } from "@/server/services/classes";
import { ServiceError } from "@/server/services/errors";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

beforeEach(() => {
  freshDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-07T12:00:00Z")); // Wednesday of week 4
});
afterEach(() => vi.useRealTimers());

const databases = { title: "Databases", moduleCode: "CMPU2007", room: "A1", weekday: "thursday", start: "10:00", end: "12:00", validFrom: "2026-09-14", validUntil: "2026-12-11" } as const;
/** "2026-10-08 10:00 A1", with the status if it isn't the usual one. */
const on = (from: string, to: string) =>
  classesBetween(from, to).map((one) => `${one.date} ${one.start} ${one.room}${one.status === "on" ? "" : ` ${one.status}`}`);

describe("createClass", () => {
  it("starts today, every week, when nothing else is said", () => {
    expect(createClass({ title: "Yoga", weekday: "friday", start: "18:00", end: "19:00" })).toMatchObject({
      moduleCode: "", kind: "lecture", room: "", validFrom: "2026-10-07", validUntil: null, weekOne: "2026-10-07", weekRule: "all", weeks: [],
    });
    expect(nextClass("2026-10-07")).toMatchObject({ title: "Yoga", date: "2026-10-09" });
  });

  it("gives each module its own colour and shares it between its classes", () => {
    const [a, b, c] = [databases, { ...databases, kind: "lab", start: "14:00", end: "16:00" } as const, { ...databases, moduleCode: "CMPU2012", title: "Networks" }].map(createClass);
    expect(b.colour).toBe(a.colour);
    expect(c.colour).not.toBe(a.colour);
  });

  it("refuses what can't be", () => {
    expect(() => createClass({ ...databases, end: "10:00" })).toThrow("end after it starts");
    expect(() => createClass({ ...databases, validUntil: "2026-09-01" })).toThrow("last day is before the first");
    expect(() => createClass({ ...databases, weekRule: "custom" })).toThrow("which weeks");
    expect(() => createClass({ ...databases, title: " " })).toThrow(ServiceError);
  });
});

describe("this week only", () => {
  it("changes one week and leaves the others", () => {
    const { id } = createClass(databases);
    editClass(id, "this_week", "2026-10-05", { weekday: "friday", room: "B2" });
    expect(on("2026-09-28", "2026-10-18")).toEqual(["2026-10-01 10:00 A1", "2026-10-09 10:00 B2 moved", "2026-10-15 10:00 A1"]);
    // A second change adds to the first.
    editClass(id, "this_week", "2026-10-09", { start: "11:00" });
    expect(on("2026-10-05", "2026-10-11")).toEqual(["2026-10-09 11:00 B2 moved"]);
    // Back to normal leaves nothing behind.
    editClass(id, "this_week", "2026-10-09", { weekday: "thursday", start: "10:00", room: "A1" });
    expect(on("2026-10-05", "2026-10-11")).toEqual(["2026-10-08 10:00 A1"]);
    expect(getDb().select().from(classExceptions).all()).toEqual([]);
  });

  it("can move to another week", () => {
    const { id } = createClass(databases);
    editClass(id, "this_week", "2026-10-08", { newDate: "2026-10-13" });
    expect(on("2026-10-05", "2026-10-18")).toEqual(["2026-10-13 10:00 A1 moved", "2026-10-15 10:00 A1"]);
  });

  it("refuses a new title, a week without the class and impossible times", () => {
    const { id } = createClass({ ...databases, weekRule: "odd" });
    expect(() => editClass(id, "this_week", "2026-09-30", { title: "DB" })).toThrow("only the day, times and room");
    expect(() => editClass(id, "this_week", "2026-10-07", { room: "B2" })).toThrow("isn't on in the week of 2026-10-05");
    expect(() => editClass(id, "this_week", "2026-09-30", { start: "12:30" })).toThrow("end after it starts");
  });
});

describe("from now on", () => {
  it("ends the class the day before and starts a new one, so the past stays", () => {
    const old = createClass(databases);
    const next = editClass(old.id, "from_date", "2026-10-07", { start: "14:00", end: "16:00", room: "C3" });
    expect(next.id).not.toBe(old.id);
    expect(next).toMatchObject({ validFrom: "2026-10-08", validUntil: "2026-12-11", title: "Databases", colour: old.colour });
    expect(listSeries().find((item) => item.id === old.id)).toMatchObject({ validUntil: "2026-10-07", room: "A1" });
    expect(on("2026-09-28", "2026-10-18")).toEqual(["2026-10-01 10:00 A1", "2026-10-08 14:00 C3", "2026-10-15 14:00 C3"]);
  });

  it("moves the whole week when the new day is earlier or later", () => {
    const early = createClass(databases);
    editClass(early.id, "from_date", "2026-10-08", { weekday: "monday" });
    expect(on("2026-09-28", "2026-10-18")).toEqual(["2026-10-01 10:00 A1", "2026-10-05 10:00 A1", "2026-10-12 10:00 A1"]);
    const [, monday] = listSeries().sort((a, b) => a.id - b.id);
    editClass(monday.id, "from_date", "2026-10-12", { weekday: "friday" });
    expect(on("2026-10-05", "2026-10-25")).toEqual(["2026-10-05 10:00 A1", "2026-10-16 10:00 A1", "2026-10-23 10:00 A1"]);
  });

  it("changes the class itself when there is nothing before to keep", () => {
    const { id } = createClass(databases);
    expect(editClass(id, "from_date", "2026-09-14", { title: "Databases 2" })).toMatchObject({ id, title: "Databases 2", validFrom: "2026-09-14" });
    expect(getDb().select().from(classSeries).all()).toHaveLength(1);
  });

  it("changes only the colour in place, for every week", () => {
    const { id } = createClass(databases);
    expect(editClass(id, "from_date", "2026-10-08", { colour: "berry" })).toMatchObject({ id, colour: "berry", validFrom: "2026-09-14" });
  });

  it("keeps odd weeks odd after a split", () => {
    const { id } = createClass({ ...databases, weekRule: "odd" });
    editClass(id, "from_date", "2026-10-05", { room: "B2" }); // week 4: the next one is week 5
    expect(on("2026-09-14", "2026-11-01")).toEqual(["2026-09-17 10:00 A1", "2026-10-01 10:00 A1", "2026-10-15 10:00 B2", "2026-10-29 10:00 B2"]);
  });

  it("carries weeks that were already cancelled or moved along", () => {
    const { id } = createClass(databases);
    cancelClass(id, "2026-10-15");
    editClass(id, "this_week", "2026-10-22", { room: "Online" });
    editClass(id, "this_week", "2026-10-08", { room: "Gym" });
    editClass(id, "from_date", "2026-10-08", { weekday: "friday", start: "09:00" });
    expect(on("2026-10-05", "2026-11-01")).toEqual(["2026-10-09 09:00 A1", "2026-10-16 09:00 A1 cancelled", "2026-10-23 09:00 Online moved", "2026-10-30 09:00 A1"]);
  });

  it("refuses a date after the class has ended, and changes nothing when the result is wrong", () => {
    const { id } = createClass(databases);
    expect(() => editClass(id, "from_date", "2026-12-12", { room: "B2" })).toThrow("has ended");
    expect(() => editClass(id, "from_date", "2026-10-08", { validUntil: "2026-10-01" })).toThrow("before the first");
    expect(listSeries()).toHaveLength(1);
    expect(listSeries()[0]).toMatchObject({ validUntil: "2026-12-11" });
  });
});

describe("cancelling and removing", () => {
  it("cancels one week and puts it back", () => {
    const { id } = createClass(databases);
    expect(cancelClass(id, "2026-10-05")).toMatchObject({ date: "2026-10-08", status: "cancelled" });
    expect(nextClass("2026-10-07")).toMatchObject({ date: "2026-10-15" });
    expect(cancelClass(id, "2026-10-08", false)).toMatchObject({ status: "on" });
    expect(on("2026-10-05", "2026-10-11")).toEqual(["2026-10-08 10:00 A1"]);
  });

  it("removes from a date on, or entirely, but never deletes the row", () => {
    const { id } = createClass(databases);
    removeClass(id, "2026-10-08");
    expect(on("2026-09-28", "2026-12-31")).toEqual(["2026-10-01 10:00 A1"]);
    removeClass(id);
    expect(listSeries()).toEqual([]);
    expect(getDb().select().from(classSeries).all()).toHaveLength(1);
    expect(() => removeClass(id)).toThrow("Unknown class");
  });
});

describe("importing", () => {
  const csv = "module_code,title,kind,room,weekday,start,end,valid_from,valid_until,weeks\nCMPU2007,Databases,lab,A1,Thu,10:00,12:00,2026-09-14,2026-12-11,\nCMPU2012,Networks,lecture,B1,Mon,09:00,11:00,2026-09-14,2026-12-11,1-3";

  it("previews without adding anything, then adds the same, once", () => {
    const preview = previewTimetable(csv);
    expect(preview.error).toBeNull();
    expect(preview.rows.map((row) => [row.name, row.error, row.duplicate])).toEqual([["CMPU2007 Databases", null, false], ["CMPU2012 Networks", null, false]]);
    expect(preview.rows[1].value).toMatchObject({ weekRule: "custom", weeks: [1, 2, 3] });
    expect(listSeries()).toEqual([]);

    expect(importTimetableText(csv)).toEqual({ added: 2, skipped: 0 });
    expect(listSeries().map(({ title, colour }) => ({ title, colour }))).toEqual(preview.rows.map((row) => ({ title: row.value!.title, colour: row.value!.colour })).reverse());
    expect(previewTimetable(csv).rows.every((row) => row.duplicate)).toBe(true);
    expect(importTimetableText(csv)).toEqual({ added: 0, skipped: 2 });
  });

  it("says which rows are wrong and adds none", () => {
    const text = `${csv}\n,Broken,seminar,,Mon,09:00,10:00,,,\n,Late,,,Mon,11:00,10:00,,,`;
    expect(previewTimetable(text).rows.map((row) => row.error)).toEqual([null, null, "kind: Use lecture, lab, tutorial or other.", "The class has to end after it starts."]);
    expect(() => importTimetableText(text)).toThrow("Broken: kind");
    expect(listSeries()).toEqual([]);
  });

  it("applies shared dates and rolls back when one class is invalid", () => {
    const { added } = importTimetable({ validFrom: "2026-09-14", validUntil: "2026-12-11", excludedDates: ["2026-10-26"], classes: [{ title: "Maths", weekday: "monday", start: "09:00", end: "10:00" }, { title: "Lab", weekday: "monday", start: "10:00", end: "11:00", validUntil: null }] });
    expect(added).toMatchObject([{ validUntil: "2026-12-11", excludedDates: ["2026-10-26"] }, { validUntil: null, weekOne: "2026-09-14" }]);
    expect(() => importTimetable({ classes: [{ title: "Fine", weekday: "monday", start: "12:00", end: "13:00" }, { title: "Not", weekday: "monday", start: "13:00", end: "12:00" }] })).toThrow();
    expect(listSeries()).toHaveLength(2);
  });
});

describe("through the API", () => {
  it("lists this week by default, with the ids needed to change it", async () => {
    const token = newToken("write");
    const created = await rest("POST", "/classes", { token, body: databases });
    expect(created.status).toBe(200);
    const list = await rest("GET", "/classes", { token });
    expect(list.body.classes).toMatchObject([{ classId: created.body.class.id, date: "2026-10-08", week: 4, status: "on" }]);
    expect(list.body.series).toHaveLength(1);
    const edited = await rest("PATCH", `/classes/${created.body.class.id}`, { token, body: { scope: "from_date", date: "2026-10-08", room: "Z9" } });
    expect(edited.body.class).toMatchObject({ room: "Z9", validFrom: "2026-10-08" });
    expect((await rest("POST", `/classes/${edited.body.class.id}/cancel`, { token, body: { date: "2026-10-08" } })).body.class.status).toBe("cancelled");
    expect((await rest("GET", "/today", { token })).body).toMatchObject({ classes: [], events: [] });
    expect((await rest("DELETE", `/classes/${edited.body.class.id}?from=2026-10-15`, { token })).status).toBe(200);
    expect((await rest("GET", "/classes?from=2026-01-01&to=2028-01-01", { token })).status).toBe(400);
    expect(getDb().select().from(activityLog).all().map((row) => row.summary)).toEqual([
      "Added class “CMPU2007 Databases”",
      "Changed class “CMPU2007 Databases” from 8 Oct 2026 on",
      "Cancelled class “CMPU2007 Databases” on 8 Oct 2026",
      "Removed class “CMPU2007 Databases” from 15 Oct 2026 on",
    ]);
  });

  it("imports over MCP", async () => {
    const client = await mcpClient(newToken("write"));
    const result = await client.callTool({ name: "import_timetable", arguments: { validFrom: "2026-09-14", validUntil: "2026-12-11", classes: [{ title: "Maths", weekday: "monday", start: "09:00", end: "10:00", weeks: [1, 2] }] } });
    expect(result.isError).toBeFalsy();
    expect(listSeries()).toMatchObject([{ title: "Maths", weekRule: "custom", weeks: [1, 2] }]);
  });
});

describe("calendar feed", () => {
  it("has the classes from 4 weeks back to 16 weeks ahead, with exceptions applied", async () => {
    const { id } = createClass({ ...databases, validFrom: "2026-08-01", validUntil: null });
    cancelClass(id, "2026-10-15");
    editClass(id, "this_week", "2026-10-08", { weekday: "friday", room: "B2" });
    getDb().insert(users).values({ id: 1, username: "owner", passwordHash: "x" }).run();
    getDb().insert(settings).values({ userId: 1, calendarToken: "feed-token" }).run();
    const ics = await (await feed(new Request("http://localhost/cal/feed-token.ics"), { params: Promise.resolve({ file: "feed-token.ics" }) })).text();
    const starts = [...ics.matchAll(/DTSTART;TZID=Europe\/Dublin:(\d{8})T100000/g)].map((match) => match[1]).sort();
    expect(starts).toContain("20261009");
    expect(starts).not.toContain("20261008");
    expect(starts).not.toContain("20261015");
    expect(starts[0]).toBe("20260910");
    expect(starts.at(-1)).toBe("20270121");
    expect(ics).toContain("LOCATION:B2");
  });
});
