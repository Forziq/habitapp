import { networkInterfaces } from "node:os";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, externalCalendars, externalEvents } from "@/db/schema";
import { CalendarFetchError, calendarUrl, fetchCalendar, isPublicAddress } from "@/server/calendar-fetch";
import { readCalendar } from "@/server/calendar-read";
import { seal, unseal } from "@/server/secret-box";
import { addCalendar, connectCalendar, eventsBetween, listCalendars, refreshCalendar, refreshDueCalendars, removeCalendar, updateCalendar } from "@/server/services/calendars";
import { freshDb, newToken, rest } from "./helpers";

const LINK = "https://calendar.example.com/private-abc123/basic.ics";
const ics = (...events: string[]) => ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//x//y//EN", ...events.map((event) => `BEGIN:VEVENT\nDTSTAMP:20260101T000000Z\n${event}\nEND:VEVENT`), "END:VCALENDAR", ""].join("\n").replaceAll("\n", "\r\n");
const dentist = "UID:1\nDTSTART;TZID=Europe/Dublin:20261007T090000\nDTEND;TZID=Europe/Dublin:20261007T093000\nSUMMARY:Dentist\nLOCATION:Main Street\\, 4";

beforeEach(() => {
  freshDb();
  vi.stubEnv("SESSION_SECRET", "test-secret-test-secret-test-secret-1234");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-07T12:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("links", () => {
  it("accepts https and webcal, and nothing that could reach inside the network", () => {
    expect(calendarUrl(" webcal://p1.example.com/a.ics#x ").href).toBe("https://p1.example.com/a.ics");
    for (const link of ["http://example.com/a.ics", "file:///etc/passwd", "https://example.com:8443/a", "https://user:pw@example.com/a", "https://0/a", "https://[::]/a", "calendar"]) {
      expect(() => calendarUrl(link), link).toThrow(CalendarFetchError);
    }
  });

  it("counts none of this machine's own loopback addresses as public, nor anything that isn't an address", () => {
    const loopback = Object.values(networkInterfaces()).flatMap((list) => list ?? []).filter((entry) => entry.internal);
    expect(loopback.length).toBeGreaterThan(0);
    for (const { address } of loopback) expect(isPublicAddress(address), address).toBe(false);
    for (const address of ["", "nonsense", "localhost"]) expect(isPublicAddress(address), address).toBe(false);
  });

  it("refuses a name that leads to this machine", async () => {
    await expect(fetchCalendar("https://localhost/a.ics")).rejects.toThrow("That address can't be used");
  });
});

describe("secrets", () => {
  it("opens only with the same key and purpose", () => {
    const sealed = seal(LINK, "a");
    expect(sealed).not.toContain("abc123");
    expect(seal(LINK, "a")).not.toBe(sealed);
    expect(unseal(sealed, "a")).toBe(LINK);
    expect(unseal(sealed, "b")).toBeNull();
    expect(unseal(`${sealed.slice(0, -2)}AA`, "a")).toBeNull();
    expect(unseal("", "a")).toBeNull();
    vi.stubEnv("SESSION_SECRET", "another-secret-another-secret-another-12");
    expect(unseal(sealed, "a")).toBeNull();
  });
});

describe("readCalendar", () => {
  const read = (...events: string[]) => readCalendar(ics(...events), "2026-10-01", "2026-11-30");

  it("puts every time zone in Dublin time", async () => {
    expect(
      await read(
        "UID:a\nDTSTART:20261007T230000Z\nDTEND:20261008T000000Z\nSUMMARY:Late",
        "UID:b\nDTSTART;TZID=America/New_York:20261101T090000\nDTEND;TZID=America/New_York:20261101T100000\nSUMMARY:Call",
      ),
    ).toEqual([
      { title: "Late", location: "", date: "2026-10-08", start: "00:00", endDate: "2026-10-08", end: "01:00" },
      { title: "Call", location: "", date: "2026-11-01", start: "14:00", endDate: "2026-11-01", end: "15:00" },
    ]);
  });

  it.each(["Europe/Dublin", "UTC", "America/New_York"])("keeps all-day events on their days when the server runs in %s", async (zone) => {
    vi.stubEnv("TZ", zone);
    expect(
      await read("UID:a\nDTSTART;VALUE=DATE:20261025\nDTEND;VALUE=DATE:20261027\nSUMMARY:Trip", "UID:b\nDTSTART;VALUE=DATE:20261101\nSUMMARY:One day", "UID:c\nDTSTART;VALUE=DATE:20261024\nDTEND;VALUE=DATE:20261025\nRRULE:FREQ=WEEKLY;COUNT=2\nSUMMARY:Weekly"),
    ).toMatchObject([
      { title: "Trip", date: "2026-10-25", endDate: "2026-10-26", start: null, end: null },
      { title: "One day", date: "2026-11-01", endDate: "2026-11-01" },
      { title: "Weekly", date: "2026-10-24", endDate: "2026-10-24" },
      { title: "Weekly", date: "2026-10-31", endDate: "2026-10-31" },
    ]);
  });

  it("writes out repeats over a clock change, without the days taken out and with the ones moved", async () => {
    const events = await read(
      "UID:r\nDTSTART;TZID=Europe/Dublin:20200106T180000\nDTEND;TZID=Europe/Dublin:20200106T190000\nRRULE:FREQ=WEEKLY;BYDAY=MO\nEXDATE;TZID=Europe/Dublin:20261012T180000\nSUMMARY:Choir",
      "UID:r\nRECURRENCE-ID;TZID=Europe/Dublin:20261019T180000\nDTSTART;TZID=Europe/Dublin:20261020T190000\nDTEND;TZID=Europe/Dublin:20261020T200000\nSUMMARY:Choir (moved)",
    );
    expect(events.filter((event) => event.date <= "2026-11-02").map((event) => `${event.date} ${event.start} ${event.title}`)).toEqual(["2026-10-05 18:00 Choir", "2026-10-20 19:00 Choir (moved)", "2026-10-26 18:00 Choir", "2026-11-02 18:00 Choir"]);
  });

  it("skips cancelled and senseless events, tidies text, and refuses what isn't a calendar", async () => {
    expect(await read("UID:a\nDTSTART:20261007T100000Z\nSTATUS:CANCELLED\nSUMMARY:Off", `UID:b\nDTSTART:20261007T100000Z\nDTEND:20261007T110000Z\nSUMMARY:${"x".repeat(400)}`, "UID:c\nDTSTART:20261007T100000Z\nRRULE:FREQ=SECONDLY\nSUMMARY:Bomb")).toMatchObject([{ title: "x".repeat(200) }]);
    await expect(readCalendar("<html>Sign in</html>", "2026-10-01", "2026-10-31")).rejects.toThrow("doesn't lead to a calendar");
  });
});

describe("connected calendars", () => {
  it("reads a calendar before adding it and keeps the link secret", async () => {
    const item = await connectCalendar({ name: "Family", url: LINK }, async () => ics(dentist));
    expect(item).toMatchObject({ name: "Family", host: "calendar.example.com", error: null });
    expect(JSON.stringify([listCalendars(), getDb().select().from(externalCalendars).all()])).not.toContain("abc123");
    expect(eventsBetween("2026-10-07", "2026-10-07")).toMatchObject([{ calendar: "Family", title: "Dentist", location: "Main Street, 4", start: "09:00", end: "09:30" }]);
    await expect(connectCalendar({ name: "Again", url: LINK.replace("https", "webcal") }, async () => ics())).rejects.toThrow("already here");
  });

  it("adds nothing when the link doesn't work", async () => {
    await expect(connectCalendar({ name: "X", url: LINK }, async () => "<html>")).rejects.toMatchObject({ name: "ServiceError", code: "invalid" });
    await expect(connectCalendar({ name: "X", url: "https://0/x" }, async () => ics())).rejects.toMatchObject({ code: "invalid" });
    expect(listCalendars()).toEqual([]);
  });

  it("shows a longer event on each of its days", async () => {
    await connectCalendar({ name: "F", url: LINK }, async () => ics("UID:a\nDTSTART;TZID=Europe/Dublin:20261007T220000\nDTEND;TZID=Europe/Dublin:20261009T020000\nSUMMARY:Ferry"));
    expect(eventsBetween("2026-10-08", "2026-10-31").map(({ date, start, end }) => [date, start, end])).toEqual([["2026-10-08", null, null], ["2026-10-09", null, "02:00"]]);
    expect(eventsBetween("2026-10-07", "2026-10-07")).toMatchObject([{ start: "22:00", end: null }]);
  });

  it("refreshes every half hour, replaces the events and keeps them when it fails", async () => {
    const { id } = await connectCalendar({ name: "F", url: LINK }, async () => ics(dentist));
    const fetch = vi.fn(async () => ics(dentist.replace("SUMMARY:Dentist", "SUMMARY:Doctor")));
    await refreshDueCalendars(new Date("2026-10-07T12:29:00Z"), fetch);
    expect(fetch).not.toHaveBeenCalled();
    await refreshDueCalendars(new Date("2026-10-07T12:30:00Z"), fetch);
    expect(fetch).toHaveBeenCalledWith(LINK);
    expect(eventsBetween("2026-10-07", "2026-10-07").map((event) => event.title)).toEqual(["Doctor"]);

    const failed = await refreshCalendar(id, async () => { throw new CalendarFetchError("The calendar's server took too long to answer."); }, new Date("2026-10-07T13:00:00Z"));
    expect(failed).toMatchObject({ error: "The calendar's server took too long to answer.", lastFetchedAt: "2026-10-07T12:30:00.000Z" });
    expect(eventsBetween("2026-10-07", "2026-10-07")).toHaveLength(1);
    expect((await refreshCalendar(id, fetch)).error).toBeNull();
  });

  it("says so when the secret has changed", async () => {
    const { id } = await connectCalendar({ name: "F", url: LINK }, async () => ics());
    vi.stubEnv("SESSION_SECRET", "another-secret-another-secret-another-12");
    expect(listCalendars()).toMatchObject([{ host: "" }]);
    expect((await refreshCalendar(id, async () => ics())).error).toContain("add it again");
  });

  it("forgets the link and the events on removal", async () => {
    const { id } = await connectCalendar({ name: "F", url: LINK }, async () => ics(dentist));
    expect(updateCalendar(id, { name: "Home", colour: "berry" })).toMatchObject({ name: "Home", colour: "berry" });
    removeCalendar(id);
    expect(listCalendars()).toEqual([]);
    expect(getDb().select().from(externalEvents).all()).toEqual([]);
    expect(getDb().select().from(externalCalendars).all()).toMatchObject([{ name: "Home", encryptedUrl: "" }]);
  });
});

describe("through the API", () => {
  it("never gives the link back, nor writes it in the log", async () => {
    const token = newToken("write");
    const added = await rest("POST", "/calendars", { token, body: { name: "Family", url: LINK } });
    expect(added.body.calendar).toMatchObject({ name: "Family", lastFetchedAt: null });
    expect(added.body.calendar).not.toHaveProperty("url");
    expect((await rest("PATCH", `/calendars/${added.body.calendar.id}`, { token, body: { name: "Us" } })).body.calendar.name).toBe("Us");
    await refreshDueCalendars(new Date(), async () => ics(dentist));
    expect((await rest("GET", "/events", { token })).body.events).toMatchObject([{ title: "Dentist", date: "2026-10-07" }]);
    expect((await rest("GET", "/today", { token })).body.events).toHaveLength(1);
    expect((await rest("DELETE", `/calendars/${added.body.calendar.id}`, { token })).status).toBe(200);
    expect((await rest("GET", "/calendars", { token })).body.calendars).toEqual([]);
    expect(JSON.stringify(getDb().select().from(activityLog).all())).not.toContain("abc123");
    expect((await rest("POST", "/calendars", { token: newToken("read"), body: { name: "x", url: LINK } })).status).toBe(403);
  });

  it("explains a link that can't be used", async () => {
    const answer = await rest("POST", "/calendars", { token: newToken("write"), body: { name: "x", url: "http://example.com/a.ics" } });
    expect(answer.status).toBe(400);
    expect(answer.body.error.message).toContain("https://");
    expect(addCalendar({ name: "ok", url: LINK }).host).toBe("calendar.example.com");
  });
});
