import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { habitLogs, lists, settings, tasks, users } from "@/db/schema";
import { handleDav } from "@/server/dav/handler";
import { listActivity } from "@/server/services/activity";
import { createHabit, setHabitLog } from "@/server/services/habits";
import { createList, deleteList, renameList } from "@/server/services/lists";
import { completeTask, createTask, deleteTask, listTasks, updateTask } from "@/server/services/tasks";
import { listAppPasswords, revokeToken } from "@/server/services/tokens";
import { freshDb, newAppPassword, newToken, rest } from "./helpers";

let password: string;

const at = (time: string) => vi.setSystemTime(new Date(time));

beforeEach(() => {
  freshDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  at("2026-12-13T12:00:00Z");
  password = newAppPassword("iPhone");
});
afterEach(() => vi.useRealTimers());

type Options = { body?: string; headers?: Record<string, string>; password?: string | null };

async function dav(method: string, path: string, options: Options = {}) {
  const secret = options.password === undefined ? password : options.password;
  const headers: Record<string, string> = { ...options.headers };
  if (secret !== null) headers.authorization = `Basic ${Buffer.from(`habit:${secret}`).toString("base64")}`;
  const response = await handleDav(new Request(`http://localhost${path}`, { method, headers, body: options.body }));
  return { status: response.status, headers: response.headers, body: await response.text() };
}

// Written to look like the requests Apple's account setup and Reminders are known to send.
const DISCOVER = `<?xml version="1.0" encoding="UTF-8"?>
<A:propfind xmlns:A="DAV:"><A:prop><A:current-user-principal/><A:principal-URL/><A:resourcetype/></A:prop></A:propfind>`;
const PRINCIPAL = `<A:propfind xmlns:A="DAV:"><A:prop><B:calendar-home-set xmlns:B="urn:ietf:params:xml:ns:caldav"/><A:displayname/><C:email-address-set xmlns:C="http://calendarserver.org/ns/"/></A:prop></A:propfind>`;
const HOME = `<A:propfind xmlns:A="DAV:"><A:prop><A:resourcetype/><A:displayname/><A:sync-token/><B:supported-calendar-component-set xmlns:B="urn:ietf:params:xml:ns:caldav"/><C:getctag xmlns:C="http://calendarserver.org/ns/"/><D:calendar-color xmlns:D="http://apple.com/ns/ical/"/></A:prop></A:propfind>`;
const ETAGS = `<A:propfind xmlns:A="DAV:"><A:prop><A:getetag/></A:prop></A:propfind>`;
const multiget = (...hrefs: string[]) =>
  `<B:calendar-multiget xmlns:B="urn:ietf:params:xml:ns:caldav"><A:prop xmlns:A="DAV:"><A:getetag/><B:calendar-data/></A:prop>${hrefs
    .map((href) => `<A:href xmlns:A="DAV:">${href}</A:href>`)
    .join("")}</B:calendar-multiget>`;
const syncBody = (token: string) =>
  `<A:sync-collection xmlns:A="DAV:"><A:sync-token>${token}</A:sync-token><A:sync-level>1</A:sync-level><A:prop><A:getetag/><A:getcontenttype/></A:prop></A:sync-collection>`;

const listPath = (key: string | number) => `/dav/lists/${key}/`;
const INBOX = listPath(1);
const item = (name: string | number, list: string | number = 1) => `${listPath(list)}${name}.ics`;
const UUID = "6F1C2B0A-93D4-4E57-8C1E-0B7A51D2E9F3";

/** A document the way Reminders writes one. */
const written = (...lines: string[]) =>
  [
    "BEGIN:VCALENDAR",
    "CALSCALE:GREGORIAN",
    "PRODID:-//Apple Inc.//iOS 26.6//EN",
    "VERSION:2.0",
    "BEGIN:VTODO",
    "CREATED:20261213T120000Z",
    "DTSTAMP:20261213T120000Z",
    "LAST-MODIFIED:20261213T120000Z",
    "SEQUENCE:0",
    "X-APPLE-SORT-ORDER:787233600",
    ...lines,
    "END:VTODO",
    "END:VCALENDAR",
    "",
  ].join("\r\n");

/** One sync the way a client does it: what changed, what's gone, and the token for next time. */
async function sync(token = "", path = INBOX) {
  const { status, body } = await dav("REPORT", path, { body: syncBody(token), headers: { depth: "0" } });
  const responses = body.match(/<d:response>[^]*?<\/d:response>/g) ?? [];
  const names = (gone: boolean) =>
    responses.filter((each) => each.includes("404 Not Found") === gone).map((each) => /([^/]+)\.ics<\/d:href>/.exec(each)![1]);
  return { status, body, token: /<\/d:response><d:sync-token>(.*?)<|<d:multistatus[^>]*><d:sync-token>(.*?)</.exec(body)?.slice(1).find(Boolean) ?? "", changed: names(false), gone: names(true) };
}

/** Changes a reminder the way Reminders does: fetch it, edit the document, put it back. */
async function edit(name: string | number, change: (document: string) => string, headers?: Record<string, string>, list: string | number = 1) {
  const current = await dav("GET", item(name, list));
  return dav("PUT", item(name, list), { body: change(current.body), headers: headers ?? { "if-match": current.headers.get("etag")! } });
}
const tick = (document: string) =>
  document.replace("STATUS:NEEDS-ACTION", "COMPLETED:20261213T120000Z\r\nPERCENT-COMPLETE:100\r\nSTATUS:COMPLETED");
const untick = (document: string) => document.replace(/STATUS:COMPLETED\r\nPERCENT-COMPLETE:100\r\nCOMPLETED:\w+/, "STATUS:NEEDS-ACTION");

const task = (id: number) => getDb().select().from(tasks).where(eq(tasks.id, id)).get()!;
const summaries = () => listActivity().items.map((entry) => entry.summary);

describe("signing in", () => {
  it("asks for a password, and takes only app passwords that still work", async () => {
    const old = newAppPassword("Old");
    revokeToken(listAppPasswords().find(({ name }) => name === "Old")!.id);
    for (const secret of [null, "", "nonsense", old, newToken("write"), newToken("read")]) {
      const response = await dav("PROPFIND", "/dav/", { password: secret, body: DISCOVER });
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toMatch(/^Basic /);
      expect(response.body).not.toContain("principal");
    }
    expect((await dav("PROPFIND", "/dav/", { body: DISCOVER })).status).toBe(207);
    expect(listAppPasswords()[0].lastUsedAt).not.toBeNull();
  });

  it("gives app passwords no access to the API", async () => {
    expect((await rest("GET", "/today", { token: password })).status).toBe(401);
  });

  it("stops an address that keeps guessing, but not one that repeats an old password", async () => {
    const from = (ip: string, secret: string) => dav("PROPFIND", "/dav/", { password: secret, headers: { "x-forwarded-for": `1.1.1.1, ${ip}` } });
    for (let i = 0; i < 30; i++) await from("home", "revoked-one");
    expect((await from("home", password)).status).toBe(207);

    for (let i = 0; i < 10; i++) expect((await from("guesser", `guess-${i}`)).status).toBe(401);
    const blocked = await from("guesser", password);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await from("home", password)).status).toBe(207);
    at("2026-12-13T12:16:00Z");
    expect((await from("guesser", password)).status).toBe(207);
  });
});

describe("finding the lists", () => {
  it("leads from the root to the principal, the home and every list", async () => {
    createList("College & <work>");
    const root = await dav("PROPFIND", "/dav/", { body: DISCOVER, headers: { depth: "0" } });
    expect(root.headers.get("dav")).toContain("calendar-access");
    expect(root.body).toContain("<d:current-user-principal><d:href>/dav/principal/</d:href></d:current-user-principal>");

    const principal = await dav("PROPFIND", "/dav/principal/", { body: PRINCIPAL, headers: { depth: "0" } });
    expect(principal.body).toContain("<c:calendar-home-set><d:href>/dav/lists/</d:href></c:calendar-home-set>");
    expect(principal.body).toMatch(/<cs:email-address-set><\/cs:email-address-set><\/d:prop><d:status>HTTP\/1.1 404/);

    const home = await dav("PROPFIND", "/dav/lists/", { body: HOME, headers: { depth: "1" } });
    expect(home.body.match(/<d:response>/g)).toHaveLength(3);
    expect(home.body).toContain("<d:displayname>Inbox</d:displayname>");
    expect(home.body).toContain("<d:displayname>College &amp; &lt;work&gt;</d:displayname>");
    expect(home.body).toContain('<c:comp name="VTODO"/>');
    expect(home.body).not.toContain("VEVENT");
  });

  it("answers OPTIONS", async () => {
    const response = await dav("OPTIONS", "/dav/principal/");
    expect(response.status).toBe(200);
    expect(response.headers.get("dav")).toContain("calendar-access");
    expect(response.headers.get("allow")).toContain("REPORT");
  });

  it("leaves lists to the app", async () => {
    const id = createList("College").id;
    expect((await dav("MKCALENDAR", listPath("new"))).status).toBe(403);
    expect((await dav("DELETE", listPath(id))).status).toBe(403);
    expect((await dav("PROPPATCH", listPath(id), { body: HOME })).body).toContain("403 Forbidden");
    expect(getDb().select().from(lists).all()).toHaveLength(2);
  });
});

describe("reading", () => {
  it("hands out the documents asked for, from that list only", async () => {
    const college = createList("College").id;
    const bread = createTask({ title: "Bread & <milk>" });
    const essay = createTask({ title: "Essay", listId: college });
    const report = await dav("REPORT", INBOX, { body: multiget(item(bread.id), `http://localhost${item(999)}`, item(essay.id, college)) });
    expect(report.body).toContain("SUMMARY:Bread &amp; &lt;milk&gt;");
    expect(report.body).not.toContain("Essay");
    expect(report.body.match(/404 Not Found/g)).toHaveLength(2);
    expect((await dav("GET", item(essay.id))).status).toBe(404);
    expect((await dav("GET", item(essay.id, college))).body).toContain("SUMMARY:Essay");
  });

  it("answers a query for to-dos, and has no events", async () => {
    createTask({ title: "Bread" });
    const query = (component: string) =>
      `<B:calendar-query xmlns:B="urn:ietf:params:xml:ns:caldav"><A:prop xmlns:A="DAV:"><A:getetag/></A:prop><B:filter><B:comp-filter name="VCALENDAR"><B:comp-filter name="${component}"/></B:comp-filter></B:filter></B:calendar-query>`;
    expect((await dav("REPORT", INBOX, { body: query("VTODO") })).body).toContain("<d:getetag>");
    expect((await dav("REPORT", INBOX, { body: query("VEVENT") })).body).not.toContain("<d:response>");
  });

  it("shows the checklist in the notes and drops tasks done long ago", async () => {
    const { id } = createTask({ title: "Essay", notes: "Ch. 3", subtasks: [{ title: "Sources", done: true }, { title: "Intro" }] });
    expect((await dav("GET", item(id))).body).toContain("DESCRIPTION:Ch. 3\\n\\nChecklist:\\n☑ Sources\\n☐ Intro");
    completeTask(id);
    const before = await sync();
    expect(before.changed).toEqual([String(id)]);
    at("2027-01-13T12:00:00Z");
    expect((await sync(before.token)).gone).toEqual([String(id)]);
  });
});

describe("syncing", () => {
  it("reports each change made in the app once, whatever made it", async () => {
    const college = createList("College").id;
    const bread = createTask({ title: "Bread" }).id;
    let last = await sync();
    expect(last.changed).toEqual([String(bread)]);

    const step = async (change: () => void) => {
      change();
      last = await sync(last.token);
      const { changed, gone } = last;
      const again = await sync(last.token);
      expect(again).toMatchObject({ token: last.token, changed: [], gone: [] });
      return { changed, gone };
    };
    const only = { changed: [String(bread)], gone: [] };
    expect(await step(() => updateTask(bread, { title: "Brown bread" }))).toEqual(only);
    expect(await step(() => updateTask(bread, { subtasks: [{ title: "Sliced" }] }))).toEqual(only);
    expect(await step(() => completeTask(bread))).toEqual(only);
    expect(await step(() => updateTask(bread, { listId: college }))).toEqual({ changed: [], gone: [String(bread)] });
    expect(await step(() => deleteList(college))).toEqual(only);
    expect(await step(() => deleteTask(bread))).toEqual({ changed: [], gone: [String(bread)] });
    // A client that never saw the task isn't told that it's gone.
    expect((await sync()).gone).toEqual([]);
  });

  it("changes the ctag together with the sync token, per list", async () => {
    const college = createList("College").id;
    const ctag = async (key: number) => /<cs:getctag>(.+?)</.exec((await dav("PROPFIND", listPath(key), { body: HOME, headers: { depth: "0" } })).body)![1];
    const before = [await ctag(1), await ctag(college)];
    createTask({ title: "Essay", listId: college });
    expect(await ctag(1)).toBe(before[0]);
    expect(await ctag(college)).not.toBe(before[1]);
    expect((await sync("", listPath(college))).token).toBe(await ctag(college));
    renameList(college, "Uni");
    expect((await dav("PROPFIND", "/dav/lists/", { body: HOME })).body).toContain("<d:displayname>Uni</d:displayname>");
  });

  it("asks for a fresh start when it doesn't know the token", async () => {
    for (const token of ["urn:habit:sync:999", "urn:habit:sync:-1", "http://elsewhere.example/1"]) {
      const { status, body } = await sync(token);
      expect(status).toBe(403);
      expect(body).toContain("valid-sync-token");
    }
  });
});

describe("ticking", () => {
  it("completes the task, logs it, and reopens it when unticked", async () => {
    const { id } = createTask({ title: "Bread" });
    expect((await edit(id, tick)).status).toBe(204);
    expect(task(id).completedAt).not.toBeNull();
    expect((await edit(id, untick)).status).toBe(204);
    expect(task(id).completedAt).toBeNull();
    expect(listActivity().items).toMatchObject([
      { summary: "Reopened task “Bread”", via: "Reminders · reopen task", tokenName: "iPhone" },
      { summary: "Completed task “Bread”", via: "Reminders · complete task" },
    ]);
  });

  it("brings the next one of a repeating task as a new reminder", async () => {
    const { id } = createTask({ title: "Bins", dueDate: "2026-12-13", recurrence: { type: "daily" } });
    const before = await sync();
    await edit(id, tick);
    const [next] = listTasks();
    expect(next).toMatchObject({ title: "Bins", dueDate: "2026-12-14" });
    expect((await sync(before.token)).changed.sort()).toEqual([String(id), String(next.id)]);
    expect((await dav("GET", item(next.id))).body).not.toContain("RRULE");
  });
});

describe("changing things in Reminders", () => {
  it("takes over edits to the title, notes, date and priority, and only logs real changes", async () => {
    const { id } = createTask({ title: "Essay", notes: "Ch. 3", subtasks: [{ title: "Sources" }], dueDate: "2026-12-18", dueTime: "15:00", reminderOffsetMin: 60 });
    await edit(id, (document) => document);
    expect(summaries()).toEqual([]);

    await edit(id, (document) =>
      document
        .replace("SUMMARY:Essay", "SUMMARY:History essay")
        .replace("DESCRIPTION:Ch. 3", "DESCRIPTION:Ch. 4\\, p. 2")
        .replaceAll("20261218T150000", "20261219T163000")
        .replace("STATUS:", "PRIORITY:5\r\nSTATUS:"),
    );
    expect(task(id)).toMatchObject({ title: "History essay", notes: "Ch. 4, p. 2", dueDate: "2026-12-19", dueTime: "16:30", priority: 2, reminderOffsetMin: 60 });
    expect(listTasks()[0].subtasks).toHaveLength(1);
    expect(summaries()).toEqual(["Changed task “History essay”"]);

    await edit(id, (document) => document.replace(/(DTSTART|DUE);.*\r\n/g, ""));
    expect(task(id)).toMatchObject({ dueDate: null, dueTime: null, reminderOffsetMin: null });
  });

  it("only changes this one of a repeating task", async () => {
    const { id } = createTask({ title: "Bins", dueDate: "2026-12-13", recurrence: { type: "daily" } });
    await edit(id, (document) => document.replace("SUMMARY:Bins", "SUMMARY:Bins and glass"));
    completeTask(id);
    expect(listTasks()[0].title).toBe("Bins");
  });

  it("adds a new reminder under the name and UID it was given", async () => {
    const college = createList("College").id;
    const body = written(
      `UID:${UUID}`,
      "SUMMARY:Return books",
      "DUE;TZID=Europe/Dublin:20261214T090000",
      "STATUS:NEEDS-ACTION",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "DESCRIPTION:Reminder",
      "TRIGGER;VALUE=DATE-TIME:20261214T090000Z",
      "END:VALARM",
    );
    expect((await dav("PUT", item(UUID, college), { body, headers: { "if-none-match": "*" } })).status).toBe(201);
    // The alert set in Reminders becomes the app's reminder.
    expect(listTasks()).toMatchObject([{ title: "Return books", listId: college, dueDate: "2026-12-14", dueTime: "09:00", reminderOffsetMin: 0 }]);
    const saved = await dav("GET", item(UUID, college));
    expect(saved.body).toContain(`UID:${UUID}`);
    expect(saved.body).not.toContain("VALARM");
    expect(summaries()).toEqual(["Added task “Return books”"]);

    // Sent again because the first answer got lost.
    expect((await dav("PUT", item(UUID, college), { body, headers: { "if-none-match": "*" } })).status).toBe(412);
    expect(listTasks()).toHaveLength(1);
  });

  it("cuts what is too long and names what has no title", async () => {
    await dav("PUT", item(UUID), { body: written(`UID:${UUID}`, `SUMMARY:${"a".repeat(500)}`, `DESCRIPTION:${"b".repeat(5000)}`) });
    expect(task(1).title).toHaveLength(200);
    expect(task(1).notes).toHaveLength(2000);
    await dav("PUT", item("other"), { body: written("UID:other", "SUMMARY:") });
    expect(task(2).title).toBe("New reminder");
  });

  it("deletes softly, and brings the task back when the delete is undone", async () => {
    const { id } = createTask({ title: "Bread" });
    const { body } = await dav("GET", item(id));
    const before = await sync();
    expect((await dav("DELETE", item(id))).status).toBe(204);
    expect(task(id).deletedAt).not.toBeNull();
    expect((await sync(before.token)).gone).toEqual([String(id)]);
    expect((await dav("DELETE", item(id))).status).toBe(404);

    expect((await dav("PUT", item(id), { body, headers: { "if-none-match": "*" } })).status).toBe(201);
    expect(task(id).deletedAt).toBeNull();
    expect(summaries()).toEqual(["Restored task “Bread”", "Deleted task “Bread”"]);
  });

  it("moves a task to another list, by MOVE or by adding it there and deleting it here", async () => {
    const college = createList("College").id;
    const { id } = createTask({ title: "Essay" });
    expect((await dav("MOVE", item(id), { headers: { destination: `http://localhost${item(id, college)}` } })).status).toBe(201);
    expect(task(id).listId).toBe(college);

    const { body } = await dav("GET", item(id, college));
    expect((await dav("PUT", item(UUID), { body, headers: { "if-none-match": "*" } })).status).toBe(201);
    expect((await dav("DELETE", item(id, college))).status).toBe(404);
    expect(listTasks()).toMatchObject([{ id, listId: 1 }]);
    expect((await dav("GET", item(UUID))).status).toBe(200);
  });
});

describe("conflicts", () => {
  const modified = (stamp: string) => (document: string) =>
    tick(document).replace(/LAST-MODIFIED:\w+/, `LAST-MODIFIED:${stamp}`).replace("SUMMARY:Bread", "SUMMARY:White bread");

  it("keeps the later of two changes", async () => {
    const { id } = createTask({ title: "Bread" });
    const old = await dav("GET", item(id));
    const headers = { "if-match": old.headers.get("etag")! };
    at("2026-12-13T13:00:00Z");
    updateTask(id, { title: "Brown bread" });

    const earlier = await dav("PUT", item(id), { body: modified("20261213T123000Z")(old.body), headers });
    expect(earlier.status).toBe(412);
    expect(task(id)).toMatchObject({ title: "Brown bread", completedAt: null });

    at("2026-12-13T14:00:00Z");
    const later = await dav("PUT", item(id), { body: modified("20261213T133000Z")(old.body), headers });
    expect(later.status).toBe(204);
    expect(task(id).title).toBe("White bread");
    expect(task(id).completedAt).not.toBeNull();
  });

  it("only brings back a task deleted in the app if the reminder was changed after that", async () => {
    const { id } = createTask({ title: "Bread" });
    const old = await dav("GET", item(id));
    const headers = { "if-match": old.headers.get("etag")! };
    at("2026-12-13T13:00:00Z");
    deleteTask(id);
    expect((await dav("PUT", item(id), { body: modified("20261213T123000Z")(old.body), headers })).status).toBe(412);
    expect(task(id).deletedAt).not.toBeNull();
    expect((await dav("PUT", item(id), { body: modified("20261213T133000Z")(old.body), headers })).status).toBe(201);
    expect(task(id).deletedAt).toBeNull();
  });

  it("refuses an edit to something it has never had", async () => {
    expect((await dav("PUT", item(UUID), { body: written("SUMMARY:Ghost"), headers: { "if-match": '"x"' } })).status).toBe(412);
    expect(listTasks()).toHaveLength(0);
  });
});

describe("Habits today", () => {
  const HABITS = listPath("habits");
  const name = (id: number, date = "2026-12-13") => `habit-${id}-${date}`;

  beforeEach(() => {
    getDb().insert(users).values({ id: 1, username: "owner", passwordHash: "x" }).run();
    getDb().insert(settings).values({ userId: 1, habitsInReminders: true }).run();
  });
  const logged = (id: number) => getDb().select().from(habitLogs).where(eq(habitLogs.habitId, id)).all();

  it("is only there when it's switched on", async () => {
    expect((await dav("PROPFIND", "/dav/lists/", { body: HOME })).body).toContain("Habits today");
    getDb().update(settings).set({ habitsInReminders: false }).run();
    expect((await dav("PROPFIND", "/dav/lists/", { body: HOME })).body).not.toContain("Habits today");
    expect((await dav("PROPFIND", HABITS, { body: ETAGS })).status).toBe(404);
  });

  it("has today's check habits, ticks them, and starts again the next day", async () => {
    const read = createHabit({ name: "Read", emoji: "📚" }).id;
    createHabit({ name: "Water", type: "count", target: 8 });
    createHabit({ name: "Gym", schedule: "weekdays", weekdays: 1 });
    const first = await sync("", HABITS);
    expect(first.changed).toEqual([name(read)]);
    expect((await dav("GET", item(name(read), "habits"))).body).toContain("SUMMARY:📚 Read");

    expect((await edit(name(read), tick, undefined, "habits")).status).toBe(204);
    expect(logged(read)).toEqual([{ habitId: read, date: "2026-12-13", source: "manual", value: 1, status: "done", note: "" }]);
    expect(summaries()).toEqual(["Ticked habit “Read” for Sun 13 Dec"]);
    const ticked = await sync(first.token, HABITS);
    expect(ticked.changed).toEqual([name(read)]);

    setHabitLog(read, "2026-12-13", 0);
    expect((await dav("GET", item(name(read), "habits"))).body).toContain("STATUS:NEEDS-ACTION");

    // 01:00 still belongs to Sunday, because the day ends at 04:00.
    at("2026-12-14T01:00:00Z");
    expect((await sync("", HABITS)).changed).toEqual([name(read)]);
    at("2026-12-14T09:00:00Z");
    const monday = await sync(ticked.token, HABITS);
    expect(monday.gone).toEqual([name(read)]);
    expect(monday.changed).toContain(name(read, "2026-12-14"));
    expect(monday.changed).toHaveLength(2);
  });

  it("counts a late tick for its own day, and refuses anything else", async () => {
    const read = createHabit({ name: "Read" }).id;
    const { body } = await dav("GET", item(name(read), "habits"));
    at("2026-12-14T09:00:00Z");
    expect((await dav("PUT", item(name(read), "habits"), { body: tick(body) })).status).toBe(204);
    expect(logged(read)).toMatchObject([{ date: "2026-12-13" }]);

    expect((await dav("PUT", item(name(read, "2026-12-20"), "habits"), { body: tick(body) })).status).toBe(404);
    expect((await dav("PUT", item(name(read, "2026-11-01"), "habits"), { body: tick(body) })).status).toBe(404);
    expect((await dav("PUT", item(UUID, "habits"), { body: written("SUMMARY:New habit") })).status).toBe(403);
    expect((await dav("DELETE", item(name(read, "2026-12-14"), "habits"))).status).toBe(403);
    const move = { headers: { destination: `http://localhost${item("x", "habits")}` } };
    const { id } = createTask({ title: "Bread" });
    expect((await dav("MOVE", item(id), move)).status).toBe(403);
  });
});

describe("odd requests", () => {
  it("answers each with an error of its own, and changes nothing", async () => {
    const { id } = createTask({ title: "Bread" });
    expect((await dav("PROPFIND", INBOX, { body: "<broken" })).status).toBe(400);
    expect((await dav("REPORT", INBOX, { body: "" })).status).toBe(400);
    expect((await dav("REPORT", INBOX, { body: '<A:expand-property xmlns:A="DAV:"/>' })).status).toBe(403);
    expect((await dav("PROPFIND", listPath(99))).status).toBe(404);
    expect((await dav("PUT", item(id), { body: "not a calendar" })).status).toBe(400);
    expect((await dav("PUT", item("%E0%A4%A"), { body: written("SUMMARY:A") })).status).toBe(403);
    expect((await dav("PUT", item("a%2Fb"), { body: written("SUMMARY:A") })).status).toBe(403);
    expect((await dav("PUT", item(UUID, 99), { body: written("SUMMARY:A") })).status).toBe(403);
    expect((await dav("POST", INBOX)).status).toBe(405);
    expect(listTasks({ status: "all" })).toHaveLength(1);
    expect(summaries()).toEqual([]);
  });
});
