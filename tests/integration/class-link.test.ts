import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, classLinks, classSeries, linkClasses } from "@/db/schema";
import type { ChangeLine } from "@/lib/class-changes";
import { addDays } from "@/lib/day";
import { answerClassChanges, listClassChanges } from "@/server/services/class-changes";
import { acceptEmptyLink, addLink, connectLink, disconnectLink, linkStatus, previewLink, refreshDueLink, refreshLink } from "@/server/services/class-link";
import { cancelClass, classesBetween, createClass, editClass, listSeries, removeClass } from "@/server/services/classes";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

const LINK = "https://timetable.example.com/private-abc123/me.ics";
/** Week 1 starts on Monday 25 January 2027. Summer time starts on 28 March, in week 9. */
const monday = (week: number, days = 0) => addDays("2027-01-25", (week - 1) * 7 + days);
const range = (first: number, last: number) => Array.from({ length: last - first + 1 }, (_, i) => first + i);

type Event = { week: number; day: number; title: string; start: string; end: string; room: string; uid: string };
const repeat = (title: string, day: number, start: string, end: string, room: string, weeks = range(1, 12)): Event[] => weeks.map((week) => ({ week, day, title, start, end, room, uid: `${title}-${day}-${week}` }));
const databases = (change: Partial<Event> = {}, weeks?: number[]) => repeat("CMPU2007 Databases - Lecture", 0, "09:00", "11:00", "A-101", weeks).map((event) => ({ ...event, ...change }));
const networks = (change: Partial<Event> = {}, weeks?: number[]) => repeat("CMPU3000 Networks - Lab", 3, "14:00", "16:00", "B-204", weeks).map((event) => ({ ...event, ...change }));

function ics(events: Event[]): string {
  const stamp = (event: Event, time: string) => `${monday(event.week, event.day).replaceAll("-", "")}T${time.replace(":", "")}00`;
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//x//y//EN",
    ...events.flatMap((event) => ["BEGIN:VEVENT", "DTSTAMP:20260101T000000Z", `UID:${event.uid}`, `DTSTART;TZID=Europe/Dublin:${stamp(event, event.start)}`, `DTEND;TZID=Europe/Dublin:${stamp(event, event.end)}`, `SUMMARY:${event.title}`, `LOCATION:${event.room}`, "END:VEVENT"]),
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

const serve = (...events: Event[][]) => async () => ics(events.flat());
const connect = (...events: Event[][]) => connectLink(LINK, serve(...events));
const update = (...events: Event[][]) => refreshLink(serve(...events));

/** What's on in a week, such as "Mon 09:00 Databases A-101". */
const inWeek = (week: number) =>
  classesBetween(monday(week), monday(week, 6)).map((one) => `${["Mon", "Tue", "Wed", "Thu", "Fri"][Math.round((Date.parse(one.date) - Date.parse(monday(week))) / 86_400_000)]} ${one.start} ${one.title} ${one.room}${one.status === "cancelled" ? " off" : ""}`);
const words = (lines: ChangeLine[]) => lines.map(({ label, text }) => (label.endsWith("lass on") ? `${label} ${text}` : text)).join(" | ");
const texts = () => listClassChanges().map((change) => [change.title, change.status, change.date, words(change.current), words(change.next)]);
const answer = (choice: "current" | "new") => answerClassChanges(listClassChanges().map(({ id }) => ({ id, choice })));
const seriesOf = (title: string) => listSeries().filter((item) => item.title === title);
const goTo = (week: number, day: number, time: string) => vi.setSystemTime(new Date(`${monday(week, day)}T${time}:00${week >= 10 ? "+01:00" : "Z"}`));

beforeEach(() => {
  freshDb();
  vi.stubEnv("SESSION_SECRET", "test-secret-test-secret-test-secret-1234");
  vi.useFakeTimers({ toFake: ["Date"] });
  // Wednesday of week 3: two weeks of Databases and Networks are over, and this week's Databases.
  goTo(3, 2, "12:00");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("connecting a link", () => {
  it("shows what it would add, then adds it with the weeks that have been", async () => {
    const preview = await previewLink(LINK, serve(databases(), networks({}, [...range(1, 5), ...range(7, 12)])));
    expect(preview.rows.map(({ name, value, duplicate }) => [name, value?.kind, value?.weekRule, duplicate])).toEqual([
      ["CMPU2007 Databases", "lecture", "all", false],
      ["CMPU3000 Networks", "lab", "custom", false],
    ]);
    expect(listSeries()).toEqual([]);

    expect(await connect(databases(), networks())).toMatchObject({ host: "timetable.example.com", classes: 2, error: null });
    expect(inWeek(1)).toEqual(["Mon 09:00 Databases A-101", "Thu 14:00 Networks B-204"]);
    expect(inWeek(12)).toEqual(["Mon 09:00 Databases A-101", "Thu 14:00 Networks B-204"]);
    expect(inWeek(13)).toEqual([]);
    expect(classesBetween(monday(4), monday(4))[0].week).toBe(4);
    expect(listClassChanges()).toEqual([]);
  });

  it("keeps the link secret", async () => {
    await connect(databases());
    expect(JSON.stringify([linkStatus(), getDb().select().from(classLinks).all()])).not.toContain("abc123");
  });

  it("adds nothing for a link that doesn't work, has no classes, or comes second", async () => {
    await expect(connectLink(LINK, async () => "<html>Sign in</html>")).rejects.toMatchObject({ code: "invalid" });
    await expect(connectLink("https://localhost/x.ics")).rejects.toMatchObject({ code: "invalid" });
    await expect(connect(databases({}, [1, 2]))).rejects.toThrow("no classes to come");
    expect([linkStatus(), listSeries()]).toEqual([null, []]);
    await connect(databases());
    await expect(connect(networks())).rejects.toThrow("follows a link already");
  });

  it("links a class that's here already instead of adding it again, and keeps how the user has it", async () => {
    createClass({ title: "DB", moduleCode: "cmpu 2007", kind: "lecture", weekday: "monday", start: "09:00", end: "11:00", room: "My seat", validFrom: monday(1), validUntil: monday(12, 4) });
    createClass({ title: "Study group", weekday: "friday", start: "10:00", end: "11:00", validFrom: monday(1) });
    expect((await previewLink(LINK, serve(databases()))).rows[0].duplicate).toBe(true);
    await connect(databases());
    expect(inWeek(4)).toEqual(["Mon 09:00 DB My seat", "Fri 10:00 Study group "]);
    await update(databases({ start: "10:00", end: "12:00" }));
    expect(inWeek(4)).toEqual(["Mon 10:00 DB My seat", "Fri 10:00 Study group "]);
  });

  it("can be added without looking; the scheduler then reads it", async () => {
    addLink(LINK);
    expect(linkStatus()).toMatchObject({ lastFetchedAt: null, classes: 0 });
    await refreshDueLink(new Date(), serve(databases()));
    expect(linkStatus()).toMatchObject({ classes: 1 });
    expect(listClassChanges()).toEqual([]);
    const fetch = vi.fn(serve(databases()));
    await refreshDueLink(new Date(Date.now() + 29 * 60_000), fetch);
    expect(fetch).not.toHaveBeenCalled();
    await refreshDueLink(new Date(Date.now() + 30 * 60_000), fetch);
    expect(fetch).toHaveBeenCalledOnce();
  });
});

describe("updates", () => {
  beforeEach(async () => {
    await connect(databases(), networks());
  });

  it("changes nothing when the link drops past weeks or numbers its events afresh", async () => {
    const before = [listSeries(), range(1, 12).map(inWeek)];
    const ids = (events: Event[]) => events.map((event) => ({ ...event, uid: Math.random().toString(36) }));
    await update(ids(databases({}, range(4, 12))), ids(networks({}, range(3, 12))));
    for (const [week, day] of [[5, 1], [11, 4], [12, 1]]) {
      goTo(week, day, "12:00");
      await update(networks({}, range(week, 12)), databases({}, range(week, 12)));
    }
    expect([listSeries(), range(1, 12).map(inWeek)]).toEqual(before);
    expect(listClassChanges()).toEqual([]);
  });

  it("shows a new time and room straight away, from now on only, and keeps them when confirmed", async () => {
    await update(databases({ start: "10:00", end: "12:00", room: "C-1" }), networks());
    expect(inWeek(3)).toEqual(["Mon 09:00 Databases A-101", "Thu 14:00 Networks B-204"]);
    expect(inWeek(4)[0]).toBe("Mon 10:00 Databases C-1");
    expect(texts()).toEqual([["Databases", "applied", monday(4), "Mondays 09:00–11:00 | A-101", "Mondays 10:00–12:00 | C-1"]]);
    answer("new");
    expect(inWeek(4)[0]).toBe("Mon 10:00 Databases C-1");
    expect(listClassChanges()).toEqual([]);
  });

  it("goes back when the user keeps the current version, and only asks again about something else", async () => {
    const changed = databases({ room: "C-1" });
    await update(changed, networks());
    answer("current");
    expect(inWeek(4)[0]).toBe("Mon 09:00 Databases A-101");
    await update(changed, networks());
    expect(listClassChanges()).toEqual([]);
    expect(inWeek(4)[0]).toBe("Mon 09:00 Databases A-101");
    await update(databases({ room: "D-1" }), networks());
    expect(texts()).toEqual([["Databases", "waiting", monday(4), "A-101", "D-1"]]);
    answer("new");
    expect(inWeek(4)[0]).toBe("Mon 09:00 Databases D-1");
  });

  it("makes one change of several updates, and none when the link goes back", async () => {
    await update(databases({ room: "C-1" }), networks());
    await update(databases({ room: "D-1" }), networks());
    expect(texts()).toEqual([["Databases", "applied", monday(4), "A-101", "D-1"]]);
    await update(databases(), networks());
    expect(listClassChanges()).toEqual([]);
    expect(inWeek(4)[0]).toBe("Mon 09:00 Databases A-101");
  });

  it("moves a class to another day, also one later in this week", async () => {
    await update(databases({ day: 4 }), networks());
    expect(inWeek(3)).toEqual(["Mon 09:00 Databases A-101", "Thu 14:00 Networks B-204", "Fri 09:00 Databases A-101"]);
    expect(inWeek(12)).toEqual(["Thu 14:00 Networks B-204", "Fri 09:00 Databases A-101"]);
    expect(texts()).toEqual([["Databases", "applied", monday(3, 4), "Mondays 09:00–11:00", "Fridays 09:00–11:00"]]);
    answer("current");
    expect(inWeek(4)).toEqual(["Mon 09:00 Databases A-101", "Thu 14:00 Networks B-204"]);
  });

  it("adds and removes classes, both of which can be undone", async () => {
    const maths = repeat("Maths", 1, "12:00", "13:00", "E-5", range(4, 12));
    await update(databases(), maths);
    expect(inWeek(4)).toEqual(["Mon 09:00 Databases A-101", "Tue 12:00 Maths E-5"]);
    expect(inWeek(2)).toEqual(["Mon 09:00 Databases A-101", "Thu 14:00 Networks B-204"]);
    expect(texts()).toEqual([
      ["Networks", "applied", monday(3, 3), "Thursdays 14:00–16:00 | B-204 | 11 Feb to 15 Apr (10 weeks)", "Removed"],
      ["Maths", "applied", monday(4, 1), "Not in your timetable", "Tuesdays 12:00–13:00 | E-5 | 16 Feb to 13 Apr (9 weeks)"],
    ]);
    answer("current");
    expect(inWeek(4)).toEqual(["Mon 09:00 Databases A-101", "Thu 14:00 Networks B-204"]);
    await update(databases(), maths);
    expect(inWeek(4)).toEqual(["Mon 09:00 Databases A-101", "Thu 14:00 Networks B-204"]);
    expect(listClassChanges()).toEqual([]);
  });

  it("follows single weeks: one off, one elsewhere", async () => {
    await update(databases({}, [...range(1, 4), ...range(6, 12)]), networks({}, range(1, 11)), networks({ day: 4, room: "Z-9" }, [12]));
    expect([inWeek(5), inWeek(12)]).toEqual([["Thu 14:00 Networks B-204"], ["Mon 09:00 Databases A-101", "Fri 14:00 Networks Z-9"]]);
    expect(texts()).toEqual([
      ["Databases", "applied", monday(5), "Class on 22 Feb", "No class on 22 Feb"],
      ["Networks", "applied", monday(12, 3), "Thu 15 Apr, 14:00–16:00 | B-204", "Fri 16 Apr, 14:00–16:00 | Z-9"],
    ]);
    answer("current");
    expect([inWeek(5), inWeek(12)]).toEqual([["Mon 09:00 Databases A-101", "Thu 14:00 Networks B-204"], ["Mon 09:00 Databases A-101", "Thu 14:00 Networks B-204"]]);
  });

  it("calls a change from some week on a change, not a class that ends and another that starts", async () => {
    await update(databases({}, range(1, 6)), databases({ start: "10:00", end: "12:00" }, range(7, 12)), networks());
    expect([inWeek(6)[0], inWeek(7)[0]]).toEqual(["Mon 09:00 Databases A-101", "Mon 10:00 Databases A-101"]);
    expect(texts()).toEqual([["Databases", "applied", monday(7), "Mondays 09:00–11:00", "Mondays 10:00–12:00"]]);
    await update(databases(), networks());
    expect(listClassChanges()).toEqual([]);
    expect(range(3, 12).map((week) => inWeek(week)[0])).toEqual(range(3, 12).map(() => "Mon 09:00 Databases A-101"));
  });

  it("keeps classes when the link fails or is suddenly empty, until the user confirms that", async () => {
    const before = listSeries();
    expect(await refreshLink(async () => "<html>Sign in</html>")).toMatchObject({ error: expect.stringContaining("doesn't lead to a calendar"), foundEmpty: false, classes: 2 });
    expect(() => acceptEmptyLink()).toThrow("isn't empty");
    expect(await update([])).toMatchObject({ foundEmpty: true, classes: 2 });
    expect(listSeries()).toEqual(before);
    expect(await update(databases(), networks())).toMatchObject({ error: null, foundEmpty: false });
    await update([]);
    expect(acceptEmptyLink()).toMatchObject({ error: null, foundEmpty: false, classes: 0 });
    expect([inWeek(2).length, inWeek(4)]).toEqual([2, []]);
    expect(await update([])).toMatchObject({ error: null, foundEmpty: false });
    // The next semester, through the same link.
    await update(databases({ room: "N-1" }, range(20, 30)));
    expect(inWeek(20)).toEqual(["Mon 09:00 Databases N-1"]);
  });
});

describe("lecturers", () => {
  const taughtBy = (name: string, change: Partial<Event> = {}) => async () => ics(databases(change)).replaceAll("SUMMARY:", `DESCRIPTION:Staff: ${name.replace(",", "\\,")}\r\nSUMMARY:`);
  const lecturer = () => classesBetween(monday(4), monday(4))[0].lecturer;

  it("come with the link, and a new one is a change to review", async () => {
    await connectLink(LINK, taughtBy("Byrne, Aoife"));
    expect(lecturer()).toBe("Aoife Byrne");
    await refreshLink(taughtBy("Walsh, Tom"));
    expect(lecturer()).toBe("Tom Walsh");
    expect(listClassChanges()).toMatchObject([{ status: "applied", current: [{ label: "Lecturer", text: "Aoife Byrne" }], next: [{ label: "Lecturer", text: "Tom Walsh" }] }]);
    answer("current");
    expect(lecturer()).toBe("Aoife Byrne");
  });

  it("are filled in without a question for a link connected before the app kept them", async () => {
    await connectLink(LINK, taughtBy("Byrne, Aoife"));
    const db = getDb();
    for (const row of db.select().from(linkClasses).all()) {
      const { lecturer: a, ...value } = row.value;
      const { lecturer: b, ...seen } = row.seen;
      expect([a, b]).toEqual(["Aoife Byrne", "Aoife Byrne"]);
      db.update(linkClasses).set({ value: value as typeof row.value, seen: seen as typeof row.seen }).run();
    }
    db.update(classSeries).set({ lecturer: "" }).run();
    expect(listClassChanges()).toEqual([]);
    await refreshLink(taughtBy("Byrne, Aoife", { room: "C-1" }));
    expect(lecturer()).toBe("Aoife Byrne");
    expect(listClassChanges()).toMatchObject([{ next: [{ label: "Room", text: "C-1" }] }]);
  });
});

describe("the college's week numbers", () => {
  it("are used for this year's classes, and start again for the next", async () => {
    const numbered = (events: Event[], weeks: string) => async () => ics(events).replaceAll("SUMMARY:", `DESCRIPTION:Module: CMPU2007\\nWeek Range: ${weeks}\\n\r\nSUMMARY:`);
    await connectLink(LINK, numbered(databases(), "23-34"));
    expect(classesBetween(monday(4), monday(4))[0].week).toBe(26);
    // Eight months later the same class is on again, in weeks 4 to 15.
    goTo(30, 0, "07:00");
    await refreshLink(numbered(databases({}, range(34, 45)), "4-15"));
    expect(classesBetween(monday(34), monday(34))[0].week).toBe(4);
    expect(classesBetween(monday(4), monday(4))[0].week).toBe(26);
  });
});

describe("the user's own changes", () => {
  beforeEach(async () => {
    await connect(databases(), networks());
  });

  it("wait for an answer where the link changes the same thing, while the rest follows", async () => {
    editClass(seriesOf("Databases")[0].id, "from_date", monday(4), { room: "Mine" });
    await update(databases({ room: "C-1", start: "10:00", end: "12:00" }), networks());
    expect(inWeek(4)[0]).toBe("Mon 10:00 Databases Mine");
    expect(texts()).toEqual([
      ["Databases", "applied", monday(4), "Mondays 09:00–11:00", "Mondays 10:00–12:00"],
      ["Databases", "waiting", monday(4), "Mine", "C-1"],
    ]);
    const [applied, waiting] = listClassChanges();
    answerClassChanges([{ id: applied.id, choice: "current" }, { id: waiting.id, choice: "new" }]);
    expect(inWeek(4)[0]).toBe("Mon 09:00 Databases C-1");
    expect(inWeek(3)[0]).toBe("Mon 09:00 Databases A-101");
  });

  it("stop being asked about when the link takes its change back", async () => {
    editClass(seriesOf("Databases")[0].id, "from_date", monday(4), { room: "Mine" });
    await update(databases({ room: "C-1" }), networks());
    expect(listClassChanges()).toHaveLength(1);
    await update(databases(), networks());
    expect(listClassChanges()).toEqual([]);
    expect(inWeek(4)[0]).toBe("Mon 09:00 Databases Mine");
  });

  it("from a later date leave the weeks before it to the link", async () => {
    editClass(seriesOf("Databases")[0].id, "from_date", monday(8), { room: "Mine" });
    await update(databases({ room: "C-1", start: "10:00", end: "12:00" }), networks());
    expect([inWeek(4)[0], inWeek(8)[0]]).toEqual(["Mon 10:00 Databases C-1", "Mon 10:00 Databases Mine"]);
    expect(listClassChanges().map(({ status, scope, next }) => [status, scope, words(next)])).toEqual(
      expect.arrayContaining([
        ["applied", "From Mon 15 Feb on", "Mondays 10:00–12:00"],
        ["applied", "15 Feb to 8 Mar (4 weeks)", "C-1"],
        ["waiting", "From Mon 15 Mar on", "C-1"],
      ]),
    );
    expect(listClassChanges()).toHaveLength(3);
    answer("new");
    expect([inWeek(4)[0], inWeek(8)[0]]).toEqual(["Mon 10:00 Databases C-1", "Mon 10:00 Databases C-1"]);
  });

  it("to one week stay, and are asked about when the link changes that week too", async () => {
    const { id } = seriesOf("Databases")[0];
    cancelClass(id, monday(5));
    editClass(id, "this_week", monday(6), { weekday: "wednesday", start: "08:00" });
    await update(databases({ start: "10:00", end: "12:00" }), networks());
    expect([inWeek(5)[0], inWeek(6)[0]]).toEqual(["Mon 10:00 Databases A-101 off", "Wed 08:00 Databases A-101"]);
    expect(texts()).toEqual([
      ["Databases", "applied", monday(4), "Mondays 09:00–11:00", "Mondays 10:00–12:00"],
      ["Databases", "waiting", monday(6), "Wed 3 Mar, 08:00–11:00", "Mon 1 Mar, 10:00–12:00"],
    ]);
    answerClassChanges(listClassChanges().map(({ id: change, status }) => ({ id: change, choice: status === "applied" ? "new" : "current" })));
    await update(databases({ start: "10:00", end: "12:00" }, [...range(1, 5), ...range(7, 12)]), networks());
    expect(inWeek(6)[0]).toBe("Wed 08:00 Databases A-101");
    expect(texts()).toEqual([["Databases", "waiting", monday(6, 2), "Class on 3 Mar", "No class on 3 Mar"]]);
    answer("new");
    expect(inWeek(6)).toEqual(["Thu 14:00 Networks B-204"]);
  });

  it("keep a class the link drops until the user says so", async () => {
    editClass(seriesOf("Networks")[0].id, "from_date", monday(4), { room: "Mine" });
    await update(databases());
    expect(inWeek(5)).toEqual(["Mon 09:00 Databases A-101", "Thu 14:00 Networks Mine"]);
    expect(texts()).toMatchObject([["Networks", "waiting", expect.any(String), expect.stringContaining("Mine"), "Removed"]]);
    answer("new");
    expect(inWeek(5)).toEqual(["Mon 09:00 Databases A-101"]);
  });

  it("a class they removed stays away, whatever the link does with it", async () => {
    removeClass(seriesOf("Networks")[0].id, monday(3, 2));
    await update(databases(), networks({ room: "C-1" }));
    await update(databases(), networks({ room: "C-1", day: 4 }, range(1, 14)));
    expect(inWeek(5)).toEqual(["Mon 09:00 Databases A-101"]);
    expect(listClassChanges()).toEqual([]);
  });

  it("classes added by hand are never compared", async () => {
    createClass({ title: "Study group", weekday: "friday", start: "10:00", end: "11:00", validFrom: monday(1) });
    await update(databases(), networks());
    expect(seriesOf("Study group")).toMatchObject([{ linked: false }]);
    expect(listClassChanges()).toEqual([]);
  });

  it("after an update take the question away", async () => {
    await update(databases({ room: "C-1" }), networks());
    editClass(seriesOf("Databases").at(-1)!.id, "from_date", monday(4), { room: "Mine" });
    expect(listClassChanges()).toEqual([]);
  });
});

describe("answers", () => {
  it("are refused when the link changed the class again in the meantime", async () => {
    await connect(databases());
    await update(databases({ room: "C-1" }));
    const [{ id }] = listClassChanges();
    await update(databases({ room: "D-1" }));
    expect(() => answerClassChanges([{ id, choice: "current" }])).toThrow("changed again");
    expect(inWeek(4)[0]).toBe("Mon 09:00 Databases D-1");
  });
});

describe("disconnecting", () => {
  it("keeps the classes as ordinary ones, or takes them off from now on", async () => {
    await connect(databases(), networks());
    await update(databases({ room: "C-1" }), networks());
    disconnectLink(true);
    expect(linkStatus()).toBeNull();
    expect(listClassChanges()).toEqual([]);
    expect(listSeries().every((item) => !item.linked)).toBe(true);
    expect(inWeek(4)).toEqual(["Mon 09:00 Databases C-1", "Thu 14:00 Networks B-204"]);
    expect(getDb().select().from(classLinks).all()).toMatchObject([{ encryptedUrl: "" }]);

    await connect(databases({ room: "C-1" }), networks());
    expect(inWeek(4)).toHaveLength(2);
    disconnectLink(false);
    expect([inWeek(2).length, inWeek(4)]).toEqual([2, []]);
    expect(getDb().select().from(classSeries).all().length).toBeGreaterThan(0);
  });
});

describe("the API", () => {
  it("connects, reports, answers and disconnects, without ever giving the link away", async () => {
    const token = newToken("write");
    expect((await rest("GET", "/timetable-link", { token })).body).toEqual({ link: null });
    expect((await rest("POST", "/timetable-link", { token, body: { url: "http://example.com/a" } })).status).toBe(400);
    const added = await rest("POST", "/timetable-link", { token, body: { url: LINK } });
    expect(added.body.link).toMatchObject({ host: "timetable.example.com", lastFetchedAt: null });
    await refreshDueLink(new Date(), serve(databases()));
    await update(databases({ room: "C-1" }));

    const { changes } = (await rest("GET", "/timetable-link/changes", { token })).body;
    expect(changes).toMatchObject([{ title: "Databases", status: "applied", current: [{ label: "Room", text: "A-101" }], next: [{ label: "Room", text: "C-1" }] }]);
    const answers = [{ id: changes[0].id, choice: "current" }];
    expect((await rest("POST", "/timetable-link/changes", { token, body: { answers } })).body).toEqual({ answered: 1 });
    expect((await rest("POST", "/timetable-link/changes", { token, body: { answers } })).status).toBe(409);
    expect((await rest("GET", "/classes", { token })).body.series[0]).toMatchObject({ linked: true, room: "A-101" });

    expect((await rest("POST", "/timetable-link/refresh", { token })).status).toBe(200);
    expect(getDb().select().from(classLinks).get()?.lastTriedAt).toBeNull();
    expect((await rest("DELETE", "/timetable-link", { token })).status).toBe(400);
    expect((await rest("DELETE", "/timetable-link?keepClasses=true", { token })).body.link.host).toBe("timetable.example.com");
    expect(listSeries().length).toBeGreaterThan(0);
    const log = getDb().select().from(activityLog).all();
    expect(log.map((entry) => entry.summary)).toEqual([
      "Connected the timetable to timetable.example.com",
      "Reviewed 1 timetable change",
      "Asked for the timetable from timetable.example.com again",
      "Disconnected the timetable from timetable.example.com",
    ]);
    expect(JSON.stringify([added.body, log])).not.toContain("abc123");
  });

  it("lets a read-only connection look, and nothing more", async () => {
    await connect(databases());
    const client = await mcpClient(newToken("read"));
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    expect(names).toEqual(expect.arrayContaining(["get_timetable_link", "list_class_changes"]));
    expect(names).not.toEqual(expect.arrayContaining(["answer_class_changes"]));
    expect((await rest("DELETE", "/timetable-link?keepClasses=false", { token: newToken("read") })).status).toBe(403);
    expect(linkStatus()).not.toBeNull();
  });
});

describe("any series of updates", () => {
  type Random = () => number;
  /** Small repeatable random numbers. */
  const randomFrom = (seed: number): Random => () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  const pick = <T>(random: Random, list: T[]) => list[Math.floor(random() * list.length)];
  const shown = () => range(3, 14).map((week) => inWeek(week).sort());
  const expected = (events: Event[]) =>
    range(3, 14).map((week) => [...new Set(events.filter((event) => event.week === week).map((event) => `${["Mon", "Tue", "Wed", "Thu", "Fri"][event.day]} ${event.start} ${event.title.slice(9)} ${event.room}`))].sort());
  const term = () => [...databases({ title: "CMPU2007 Databases" }), ...networks({ title: "CMPU3000 Networks" })];

  /** Moves, drops or changes some weeks of one class. */
  function change(random: Random, events: Event[], drop = true): Event[] {
    const title = pick(random, [...new Set(events.map((event) => event.title))]);
    const from = pick(random, range(4, 12));
    const to = random() < 0.5 ? 12 : pick(random, range(from, 12));
    const hit = (event: Event) => event.title === title && event.week >= from && event.week <= to;
    const how = drop ? random() : 0.25 + random() * 0.75;
    if (how < 0.25) {
      const left = events.filter((event) => !hit(event));
      return left.length > 0 ? left : events;
    }
    const day = pick(random, [0, 1, 2, 3, 4]);
    const room = pick(random, ["R-1", "R-2", "A-101"]);
    const different = how < 0.5 ? { room } : how < 0.75 ? { day } : { start: "12:00", end: "13:00" };
    return events.map((event) => (hit(event) ? { ...event, ...different } : event));
  }

  // Monday morning of week 3, before anything is on, so every week can still change.
  beforeEach(() => goTo(3, 0, "07:00"));

  it.each(range(1, 40))("ends with the timetable the link has, or the first one if every change is turned down (%i)", async (seed) => {
    const random = randomFrom(seed * 7919);
    let events = term();
    await connect(events);
    const first = shown();
    expect(first).toEqual(expected(events));
    for (let i = 0; i < 4; i++) {
      events = change(random, events);
      expect(await update(events)).toMatchObject({ error: null });
      expect(shown()).toEqual(expected(events));
    }
    if (listClassChanges().length > 0) answer("current");
    expect([shown(), listClassChanges()]).toEqual([first, []]);
    await update(events);
    expect([shown(), listClassChanges()]).toEqual([first, []]);
  });

  it.each(range(1, 40))("keeps the user's changes unless they choose the link's (%i)", async (seed) => {
    const random = randomFrom(seed * 104729);
    let events = term();
    await connect(events);
    for (let i = 0; i < 4; i++) {
      const item = pick(random, listSeries().filter((one) => one.validUntil! >= monday(4)));
      const week = pick(random, classesBetween(monday(4), monday(12, 6)).filter((one) => one.classId === item.id))?.plannedDate;
      if (week) editClass(item.id, random() < 0.5 ? "this_week" : "from_date", week, random() < 0.5 ? { room: "Mine" } : { start: "08:00", end: "08:45" });
      const mine = classesBetween(monday(3), monday(14)).filter((one) => one.room === "Mine").length;
      // Nothing is dropped, so every change of the user's has to survive.
      events = change(random, events, false);
      expect(await update(events)).toMatchObject({ error: null });
      expect(classesBetween(monday(3), monday(14)).filter((one) => one.room === "Mine")).toHaveLength(mine);
      const before = shown();
      const changes = listClassChanges();
      const waiting = changes.filter((one) => one.status === "waiting");
      const applied = changes.filter((one) => one.status === "applied");
      // Answers that keep things as they are don't change the timetable.
      if (changes.length > 0 && random() < 0.5) {
        answerClassChanges([...waiting.map(({ id }) => ({ id, choice: "current" as const })), ...applied.map(({ id }) => ({ id, choice: "new" as const }))]);
        expect([shown(), listClassChanges()]).toEqual([before, []]);
      }
    }
  });
});
