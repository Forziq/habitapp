import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleDav } from "@/server/dav/handler";
import { listActivity } from "@/server/services/activity";
import { createList } from "@/server/services/lists";
import { completeTask, createTask, deleteTask, listTasks, updateTask } from "@/server/services/tasks";
import { freshDb, newToken } from "./helpers";

let password: string;

beforeEach(() => {
  freshDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-13T12:00:00Z"));
  password = newToken("write", "iPhone");
});
afterEach(() => vi.useRealTimers());

async function dav(method: string, path: string, options: { body?: string; headers?: Record<string, string>; password?: string | null } = {}) {
  const secret = options.password === undefined ? password : options.password;
  const headers: Record<string, string> = { ...options.headers };
  if (secret !== null) headers.authorization = `Basic ${Buffer.from(`egor:${secret}`).toString("base64")}`;
  const response = await handleDav(new Request(`http://localhost${path}`, { method, headers, body: options.body }));
  return { status: response.status, headers: response.headers, body: await response.text() };
}

// Shaped like what Apple's account setup and Reminders send.
const DISCOVER = `<?xml version="1.0" encoding="UTF-8"?>
<A:propfind xmlns:A="DAV:"><A:prop><A:current-user-principal/><A:principal-URL/><A:resourcetype/></A:prop></A:propfind>`;
const PRINCIPAL = `<A:propfind xmlns:A="DAV:"><A:prop><B:calendar-home-set xmlns:B="urn:ietf:params:xml:ns:caldav"/><A:displayname/><C:email-address-set xmlns:C="http://calendarserver.org/ns/"/></A:prop></A:propfind>`;
const HOME = `<A:propfind xmlns:A="DAV:"><A:prop><A:resourcetype/><A:displayname/><B:supported-calendar-component-set xmlns:B="urn:ietf:params:xml:ns:caldav"/><C:getctag xmlns:C="http://calendarserver.org/ns/"/><D:calendar-color xmlns:D="http://apple.com/ns/ical/"/></A:prop></A:propfind>`;
const ETAGS = `<A:propfind xmlns:A="DAV:"><A:prop><A:getetag/></A:prop></A:propfind>`;
const multiget = (...hrefs: string[]) =>
  `<B:calendar-multiget xmlns:B="urn:ietf:params:xml:ns:caldav"><A:prop xmlns:A="DAV:"><A:getetag/><B:calendar-data/></A:prop>${hrefs
    .map((href) => `<A:href xmlns:A="DAV:">${href}</A:href>`)
    .join("")}</B:calendar-multiget>`;

const LIST = "/dav/lists/1/";
const item = (id: number) => `${LIST}${id}.ics`;

const ctag = async () => /<cs:getctag>(.+?)</.exec((await dav("PROPFIND", LIST, { body: HOME, headers: { depth: "0" } })).body)![1];
const isDone = (id: number) => listTasks({ status: "completed" }).some((task) => task.id === id);

/** Ticks (or unticks) the way Reminders does: fetch, change the document, put it back. */
async function tick(id: number, done = true, headers?: Record<string, string>) {
  const current = await dav("GET", item(id));
  const body = done
    ? current.body.replace("STATUS:NEEDS-ACTION", "COMPLETED:20261213T120000Z\r\nPERCENT-COMPLETE:100\r\nSTATUS:COMPLETED")
    : current.body.replace(/STATUS:COMPLETED\r\nPERCENT-COMPLETE:100\r\nCOMPLETED:.*/, "STATUS:NEEDS-ACTION");
  return dav("PUT", item(id), { body, headers: headers ?? { "if-match": current.headers.get("etag")! } });
}

describe("signing in", () => {
  it("asks for a password and refuses wrong, read-only and revoked ones", async () => {
    for (const secret of [null, "", "habit_nonsense", newToken("read")]) {
      const response = await dav("PROPFIND", "/dav/", { password: secret, body: DISCOVER });
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toMatch(/^Basic /);
      expect(response.body).not.toContain("principal");
    }
  });
});

describe("finding the list", () => {
  it("leads from the root to the principal, the home and the Inbox", async () => {
    const root = await dav("PROPFIND", "/dav/", { body: DISCOVER, headers: { depth: "0" } });
    expect(root.status).toBe(207);
    expect(root.headers.get("dav")).toContain("calendar-access");
    expect(root.body).toContain("<d:current-user-principal><d:href>/dav/principal/</d:href></d:current-user-principal>");

    const principal = await dav("PROPFIND", "/dav/principal/", { body: PRINCIPAL, headers: { depth: "0" } });
    expect(principal.body).toContain("<c:calendar-home-set><d:href>/dav/lists/</d:href></c:calendar-home-set>");
    expect(principal.body).toMatch(/<cs:email-address-set><\/cs:email-address-set><\/d:prop><d:status>HTTP\/1.1 404/);

    const home = await dav("PROPFIND", "/dav/lists/", { body: HOME, headers: { depth: "1" } });
    expect(home.body.match(/<d:response>/g)).toHaveLength(2);
    expect(home.body).toContain("<d:displayname>Inbox</d:displayname>");
    expect(home.body).toContain('<c:comp name="VTODO"/>');
    expect(home.body).toContain("<d:resourcetype><d:collection/><c:calendar/></d:resourcetype>");
  });

  it("answers OPTIONS with what it can do", async () => {
    const response = await dav("OPTIONS", "/dav/principal/");
    expect(response.status).toBe(200);
    expect(response.headers.get("dav")).toContain("calendar-access");
    expect(response.headers.get("allow")).toContain("REPORT");
  });
});

describe("reading", () => {
  it("lists the Inbox's tasks and hands out the documents asked for", async () => {
    const other = createList("College").id;
    const first = createTask({ title: "Bread & <milk>" });
    const second = createTask({ title: "Essay", dueDate: "2026-12-18", dueTime: "15:00" });
    const elsewhere = createTask({ title: "Not here", listId: other });

    const listing = await dav("PROPFIND", LIST, { body: ETAGS, headers: { depth: "1" } });
    expect(listing.body).toContain(item(first.id));
    expect(listing.body).toContain(item(second.id));
    expect(listing.body).not.toContain(item(elsewhere.id));

    const report = await dav("REPORT", LIST, { body: multiget(item(first.id), item(999), item(elsewhere.id)) });
    expect(report.status).toBe(207);
    expect(report.body).toContain("SUMMARY:Bread &amp; &lt;milk&gt;");
    expect(report.body).not.toContain("SUMMARY:Essay");
    expect(report.body.match(/404 Not Found/g)).toHaveLength(2);
    expect((await dav("GET", item(elsewhere.id))).status).toBe(404);
  });

  it("answers a query for to-dos, and has no events", async () => {
    createTask({ title: "Bread" });
    const query = (component: string) =>
      `<B:calendar-query xmlns:B="urn:ietf:params:xml:ns:caldav"><A:prop xmlns:A="DAV:"><A:getetag/></A:prop><B:filter><B:comp-filter name="VCALENDAR"><B:comp-filter name="${component}"/></B:comp-filter></B:filter></B:calendar-query>`;
    expect((await dav("REPORT", LIST, { body: query("VTODO") })).body).toContain("<d:getetag>");
    expect((await dav("REPORT", LIST, { body: query("VEVENT") })).body).not.toContain("<d:response>");
  });

  it("changes the list's ctag with every change made in the app, and only then", async () => {
    const seen = new Set([await ctag()]);
    const steps = [
      () => createTask({ title: "Bread" }).id,
      () => updateTask(1, { title: "Brown bread" }),
      () => completeTask(1),
      () => deleteTask(1),
    ];
    for (const step of steps.slice(0, 3)) {
      step();
      seen.add(await ctag());
      seen.add(await ctag());
    }
    expect(seen.size).toBe(4);
    const before = await ctag();
    steps[3]();
    expect(await ctag()).not.toBe(before);
  });
});

describe("ticking", () => {
  it("completes the task, logs it, and reopens it when unticked", async () => {
    const { id } = createTask({ title: "Bread" });
    expect((await tick(id)).status).toBe(204);
    expect(isDone(id)).toBe(true);
    expect((await dav("GET", item(id))).body).toContain("STATUS:COMPLETED");

    expect((await tick(id, false)).status).toBe(204);
    expect(isDone(id)).toBe(false);
    expect(listActivity().items).toMatchObject([
      { summary: "Reopened task “Bread”", via: "Reminders · reopen task", tokenName: "iPhone" },
      { summary: "Completed task “Bread”", via: "Reminders · complete task" },
    ]);
  });

  it("adds the next one of a repeating task", async () => {
    const { id } = createTask({ title: "Bins", dueDate: "2026-12-13", recurrence: { type: "daily" } });
    await tick(id);
    const [next] = listTasks();
    expect(next).toMatchObject({ title: "Bins", dueDate: "2026-12-14" });
    expect((await dav("PROPFIND", LIST, { body: ETAGS, headers: { depth: "1" } })).body).toContain(item(next.id));
  });

  it("refuses a change based on an old version", async () => {
    const { id } = createTask({ title: "Bread" });
    const etag = (await dav("GET", item(id))).headers.get("etag")!;
    updateTask(id, { title: "Brown bread" });
    expect((await tick(id, true, { "if-match": etag })).status).toBe(412);
    expect(isDone(id)).toBe(false);
  });

  it("changes nothing for new reminders, other documents and deletes", async () => {
    const { id } = createTask({ title: "Bread" });
    const { body } = await dav("GET", item(id));
    expect((await dav("PUT", `${LIST}A1B2.ics`, { body, headers: { "if-none-match": "*" } })).status).toBe(403);
    expect((await dav("PUT", item(id), { body: "not a calendar" })).status).toBe(400);
    expect((await dav("DELETE", item(id))).status).toBe(405);
    expect(listTasks({ status: "all" })).toHaveLength(1);
    expect(listActivity().items).toHaveLength(0);
  });
});

describe("odd requests", () => {
  it("answers bad XML, unknown paths and unknown reports without failing", async () => {
    expect((await dav("PROPFIND", LIST, { body: "<broken" })).status).toBe(400);
    expect((await dav("REPORT", LIST, { body: "" })).status).toBe(400);
    expect((await dav("PROPFIND", "/dav/lists/99/")).status).toBe(404);
    expect((await dav("REPORT", LIST, { body: '<A:sync-collection xmlns:A="DAV:"/>' })).status).toBe(403);
    expect((await dav("PROPPATCH", LIST, { body: HOME })).body).toContain("403 Forbidden");
  });
});
