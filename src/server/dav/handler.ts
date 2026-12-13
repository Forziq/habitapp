// The CalDAV server Apple Reminders talks to (RFC 4791): /dav/ names the user, /dav/principal/
// names the place the lists are in, /dav/lists/<list>/ is a list and <task>.ics in it a reminder.
import type { ApiToken } from "@/db/schema";
import { retryAfter } from "@/server/auth/api-token";
import { ServiceError } from "@/server/services/errors";
import { findReminder, listReminders, reminderList, saveReminder, type Reminder } from "@/server/services/reminders";
import { verifyToken } from "@/server/services/tokens";
import {
  CALDAV,
  CALENDAR_SERVER,
  DAV,
  elements,
  escapeXml,
  missingResponse,
  multistatus,
  parseXml,
  propKey,
  propResponse,
  refusedResponse,
  requestedProps,
  type PropName,
  type Props,
} from "./xml";

const ROOT = "/dav/";
const PRINCIPAL = "/dav/principal/";
const HOME = "/dav/lists/";
const ALLOW = "OPTIONS, GET, HEAD, PUT, PROPFIND, PROPPATCH, REPORT";
const TODO_TYPE = "text/calendar; charset=utf-8; component=VTODO";

const listHref = (listId: number) => `${HOME}${listId}/`;
const reminderHref = (listId: number, taskId: number) => `${listHref(listId)}${taskId}.ics`;

type Resource = { href: string; props: Props; /** Read only when Depth asks for them. */ children?: () => Resource[] };

function props(...entries: [ns: string, name: string, value: string][]): Props {
  return new Map(entries.map(([ns, name, value]) => [propKey({ ns, name }), value]));
}

const href = (path: string) => `<d:href>${path}</d:href>`;
const privileges = (...names: string[]) => names.map((name) => `<d:privilege><d:${name}/></d:privilege>`).join("");
const reports = (...names: string[]) =>
  names.map((name) => `<d:supported-report><d:report><c:${name}/></d:report></d:supported-report>`).join("");

const USER: [string, string, string][] = [
  [DAV, "current-user-principal", href(PRINCIPAL)],
  [DAV, "owner", href(PRINCIPAL)],
];

function root(): Resource {
  return { href: ROOT, props: props([DAV, "resourcetype", "<d:collection/>"], ...USER) };
}

function principal(): Resource {
  return {
    href: PRINCIPAL,
    props: props(
      [DAV, "resourcetype", "<d:collection/><d:principal/>"],
      [DAV, "displayname", "Habit"],
      [DAV, "principal-URL", href(PRINCIPAL)],
      [DAV, "principal-collection-set", href(ROOT)],
      [CALDAV, "calendar-home-set", href(HOME)],
      [CALDAV, "calendar-user-address-set", href(PRINCIPAL)],
      ...USER,
    ),
  };
}

function home(): Resource {
  return {
    href: HOME,
    props: props(
      [DAV, "resourcetype", "<d:collection/>"],
      [DAV, "current-user-privilege-set", privileges("read")],
      ...USER,
    ),
    children: () => [list()],
  };
}

function list(): Resource {
  const { id, name, ctag } = reminderList();
  return {
    href: listHref(id),
    props: props(
      [DAV, "resourcetype", "<d:collection/><c:calendar/>"],
      [DAV, "displayname", escapeXml(name)],
      [DAV, "current-user-privilege-set", privileges("read", "write-content")],
      [DAV, "supported-report-set", reports("calendar-query", "calendar-multiget")],
      [CALDAV, "supported-calendar-component-set", '<c:comp name="VTODO"/>'],
      [CALENDAR_SERVER, "getctag", ctag],
      ...USER,
    ),
    children: () => listReminders().map((reminder) => item(id, reminder)),
  };
}

function item(listId: number, { taskId, document, etag, updatedAt }: Reminder): Resource {
  return {
    href: reminderHref(listId, taskId),
    props: props(
      [DAV, "resourcetype", ""],
      [DAV, "getetag", escapeXml(etag)],
      [DAV, "getcontenttype", TODO_TYPE],
      [DAV, "getcontentlength", String(Buffer.byteLength(document))],
      [DAV, "getlastmodified", updatedAt.toUTCString()],
      [DAV, "current-user-privilege-set", privileges("read", "write-content")],
      [CALDAV, "calendar-data", escapeXml(document)],
      ...USER,
    ),
  };
}

type Target = { resource: Resource; reminder?: Reminder; isList?: boolean };

function find(pathname: string): Target | null {
  const path = pathname.endsWith(".ics") ? pathname : pathname.replace(/\/*$/, "/");
  if (path === ROOT) return { resource: root() };
  if (path === PRINCIPAL) return { resource: principal() };
  if (path === HOME) return { resource: home() };
  const listId = reminderList().id;
  if (path === listHref(listId)) return { resource: list(), isList: true };
  const taskId = Number(/\/(\d+)\.ics$/.exec(path)?.[1]);
  if (path !== reminderHref(listId, taskId)) return null;
  const reminder = findReminder(taskId);
  return reminder && { resource: item(listId, reminder), reminder };
}

function reply(status: number, body: string | null = null, headers: Record<string, string> = {}): Response {
  return new Response(body, { status, headers: { DAV: "1, 3, calendar-access", "Cache-Control": "no-store", ...headers } });
}

function xmlReply(responses: string[]): Response {
  return reply(207, multistatus(responses), { "Content-Type": "application/xml; charset=utf-8" });
}

/** An app password is one of the API tokens, sent as the password of HTTP Basic. Any user name will do. */
function authenticate(request: Request): ApiToken | Response {
  const [, encoded] = /^Basic +(\S+)$/i.exec(request.headers.get("authorization") ?? "") ?? [];
  const credentials = encoded ? Buffer.from(encoded, "base64").toString("utf8") : "";
  const token = verifyToken(credentials.slice(credentials.indexOf(":") + 1));
  if (!token || token.scope !== "write") {
    return reply(401, "Wrong or missing password.", { "WWW-Authenticate": 'Basic realm="Habit", charset="UTF-8"' });
  }
  const wait = retryAfter(token.id, Date.now());
  return wait > 0 ? reply(429, "Too many requests.", { "Retry-After": String(wait) }) : token;
}

function propfind(request: Request, resource: Resource, wanted: PropName[] | null): Response {
  const depth = request.headers.get("depth");
  const found = depth === "0" ? [resource] : [resource, ...(resource.children?.() ?? [])];
  return xmlReply(found.map((each) => propResponse(each.href, withoutData(each.props, wanted), wanted)));
}

/** "All properties" doesn't include whole documents. */
function withoutData(all: Props, wanted: PropName[] | null): Props {
  if (wanted) return all;
  return new Map([...all].filter(([key]) => key !== propKey({ ns: CALDAV, name: "calendar-data" })));
}

function report(resource: Resource, body: string): Response {
  const query = parseXml(body);
  if (!query) return reply(400, "The body isn't valid XML.");
  const wanted = requestedProps(query);
  const reminders = resource.children?.() ?? [];

  if (query.namespaceURI === CALDAV && query.localName === "calendar-multiget") {
    const byHref = new Map(reminders.map((each) => [each.href, each]));
    return xmlReply(
      elements(query, DAV, "href").map((el) => {
        const path = new URL((el.textContent ?? "").trim(), "http://localhost").pathname;
        const found = byHref.get(path);
        return found ? propResponse(found.href, found.props, wanted) : missingResponse(path);
      }),
    );
  }
  if (query.namespaceURI === CALDAV && query.localName === "calendar-query") {
    const components = elements(query, CALDAV, "comp-filter").map((el) => el.getAttribute("name"));
    const onlyOthers = components.some((name) => name !== "VCALENDAR") && !components.includes("VTODO");
    return xmlReply(onlyOthers ? [] : reminders.map((each) => propResponse(each.href, each.props, wanted)));
  }
  return reply(403, `<?xml version="1.0" encoding="utf-8"?>\n<d:error xmlns:d="DAV:"><d:supported-report/></d:error>`, {
    "Content-Type": "application/xml; charset=utf-8",
  });
}

function put(request: Request, reminder: Reminder, body: string, token: ApiToken): Response {
  const match = request.headers.get("if-match");
  if (match && match !== "*" && !match.split(",").some((etag) => etag.trim() === reminder.etag)) {
    return reply(412, "The reminder has changed. Fetch it again.");
  }
  saveReminder(reminder.taskId, body, token.id);
  // No ETag: the stored reminder isn't the one that was sent, so Reminders has to fetch it.
  return reply(204);
}

function answer(request: Request, body: string): Response {
  const token = authenticate(request);
  if (token instanceof Response) return token;
  const target = find(new URL(request.url).pathname);
  if (request.method === "OPTIONS") return reply(200, null, { Allow: ALLOW });
  // The spike only reads and ticks: no new reminders yet.
  if (!target) return request.method === "PUT" ? reply(403, "New reminders can't be added yet.") : reply(404);
  const { resource, reminder, isList } = target;

  switch (request.method) {
    case "PROPFIND": {
      const xml = body.trim() === "" ? null : parseXml(body);
      if (!xml && body.trim() !== "") return reply(400, "The body isn't valid XML.");
      return propfind(request, resource, requestedProps(xml));
    }
    case "PROPPATCH":
      return xmlReply([refusedResponse(resource.href, requestedProps(parseXml(body)) ?? [])]);
    case "REPORT":
      if (isList) return report(resource, body);
      break;
    case "GET":
    case "HEAD":
      if (!reminder) break;
      return reply(200, request.method === "HEAD" ? null : reminder.document, { "Content-Type": TODO_TYPE, ETag: reminder.etag });
    case "PUT":
      if (reminder) return put(request, reminder, body, token);
      break;
  }
  return reply(405, null, { Allow: ALLOW });
}

/**
 * For the test on real devices: which requests Apple's clients send. Request XML only names
 * properties; of a saved reminder only the property names are kept, never the text.
 */
function logRequest(request: Request, body: string, status: number): void {
  const sent = request.method === "PUT" ? body.split(/\r?\n/).map((line) => /^[A-Z-]+/.exec(line)?.[0]).filter(Boolean).join(" ") : body;
  const header = (name: string) => request.headers.get(name) ?? "-";
  console.log(
    `[dav] ${status} ${request.method} ${new URL(request.url).pathname} depth=${header("depth")} if-match=${header("if-match")} ` +
      `if-none-match=${header("if-none-match")} agent=${header("user-agent")} body=${JSON.stringify(sent.slice(0, 3000))}`,
  );
}

export async function handleDav(request: Request): Promise<Response> {
  const body = await request.text();
  let response: Response;
  try {
    response = answer(request, body);
  } catch (error) {
    if (error instanceof ServiceError) {
      response = reply(error.code === "not_found" ? 404 : 400, error.message);
    } else {
      console.error(`[dav] ${request.method} failed`, error);
      response = reply(500);
    }
  }
  if (process.env.NODE_ENV !== "test") logRequest(request, body, response.status);
  return response;
}
