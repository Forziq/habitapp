// The CalDAV server Apple Reminders talks to (RFC 4791, and RFC 6578 for sync tokens). /dav/ names
// the user, /dav/principal/ the place the lists are in, /dav/lists/<list>/ is a list and
// <name>.ics in it a reminder.
import type { ApiToken } from "@/db/schema";
import { checkAppPassword } from "@/server/auth/app-password";
import { reportError } from "@/server/report-error";
import { ServiceError, type ServiceErrorCode } from "@/server/services/errors";
import {
  HABITS,
  changesSince,
  collections,
  moveReminder,
  removeReminder,
  saveReminder,
  syncState,
  type Collection,
  type Reminder,
} from "@/server/services/reminders";
import {
  APPLE_ICAL,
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
const ALLOW = "OPTIONS, GET, HEAD, PUT, DELETE, MOVE, PROPFIND, PROPPATCH, REPORT";
const TODO_TYPE = "text/calendar; charset=utf-8; component=VTODO";
const XML_TYPE = { "Content-Type": "application/xml; charset=utf-8" };
const SYNC_TOKEN = "urn:habit:sync:";
const STATUS: Record<ServiceErrorCode, number> = { invalid: 400, forbidden: 403, not_found: 404, conflict: 412 };

const listHref = (key: string) => `${HOME}${key}/`;
const reminderHref = (key: string, name: string) => `${listHref(key)}${encodeURIComponent(name)}.ics`;

type Resource = { href: string; props: Props; /** Read only when Depth asks for them. */ children?: () => Resource[] };

function props(...entries: [ns: string, name: string, value: string][]): Props {
  return new Map(entries.map(([ns, name, value]) => [propKey({ ns, name }), value]));
}

const href = (path: string) => `<d:href>${path}</d:href>`;
const privileges = (...names: string[]) => names.map((name) => `<d:privilege><d:${name}/></d:privilege>`).join("");
const reports = (...names: string[]) =>
  names.map((name) => `<d:supported-report><d:report><${name}/></d:report></d:supported-report>`).join("");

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
    children: () => collections().map(list),
  };
}

function list({ key, name }: Collection, index: number): Resource {
  const { seq, reminders } = syncState(key);
  const token = `${SYNC_TOKEN}${seq}`;
  const writing = key === HABITS ? ["write-content"] : ["write-content", "bind", "unbind"];
  return {
    href: listHref(key),
    props: props(
      [DAV, "resourcetype", "<d:collection/><c:calendar/>"],
      [DAV, "displayname", escapeXml(name)],
      [DAV, "current-user-privilege-set", privileges("read", ...writing)],
      [DAV, "supported-report-set", reports("c:calendar-query", "c:calendar-multiget", "d:sync-collection")],
      [DAV, "sync-token", token],
      [CALDAV, "supported-calendar-component-set", '<c:comp name="VTODO"/>'],
      [CALENDAR_SERVER, "getctag", token],
      [APPLE_ICAL, "calendar-order", String(index + 1)],
      ...USER,
    ),
    children: () => reminders.map((reminder) => item(key, reminder)),
  };
}

function item(key: string, { name, document, etag, updatedAt }: Reminder): Resource {
  return {
    href: reminderHref(key, name),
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

/** What a path stands for. key is the list it's in; name the reminder, which may not exist (yet). */
type Target = { key?: string; name?: string; resource: Resource | null; reminder?: Reminder };

function find(path: string): Target {
  const [, key, file] = /^\/dav\/lists\/([^/]+)(?:\/([^/]+))?\/*$/.exec(path) ?? [];
  if (!key) {
    const fixed = [root, principal, home].map((make) => make()).find(({ href }) => href === path.replace(/\/*$/, "/"));
    return { resource: fixed ?? null };
  }
  const lists = collections();
  const index = lists.findIndex((collection) => collection.key === key);
  if (index === -1) return { resource: null };
  if (!file) return { key, resource: list(lists[index], index) };
  const name = fileName(file);
  if (name === null) return { resource: null };
  const reminder = syncState(key).reminders.find((each) => each.name === name);
  return { key, name, reminder, resource: reminder ? item(key, reminder) : null };
}

/** "A%20b.ics" → "A b", or null if it isn't a name a reminder can have. */
function fileName(file: string): string | null {
  if (!file.endsWith(".ics")) return null;
  try {
    const name = decodeURIComponent(file.slice(0, -4));
    return name.length > 0 && name.length <= 200 && !/[/\p{Cc}]/u.test(name) ? name : null;
  } catch {
    return null;
  }
}

/** The path of a URL in a request. It can come as a whole URL or only the path. */
function pathOf(url: string): string {
  return URL.parse(url.trim(), "http://localhost")?.pathname ?? "";
}

// iCal and Reminders only take a server for CalDAV if every reply says so.
function reply(status: number, body: string | null = null, headers: Record<string, string> = {}): Response {
  return new Response(body, { status, headers: { DAV: "1, 3, calendar-access", "Cache-Control": "no-store", ...headers } });
}

function errorReply(condition: string): Response {
  return reply(403, `<?xml version="1.0" encoding="utf-8"?>\n<d:error xmlns:d="DAV:"><d:${condition}/></d:error>`, XML_TYPE);
}

function xmlReply(responses: string[], syncToken?: string): Response {
  return reply(207, multistatus(responses, syncToken), XML_TYPE);
}

function authenticate(request: Request): ApiToken | Response {
  const result = checkAppPassword(request);
  if ("token" in result) return result.token;
  if (result.status === 429) return reply(429, "Too many requests.", { "Retry-After": String(result.retryAfter) });
  return reply(401, "Wrong or missing password.", { "WWW-Authenticate": 'Basic realm="Habit", charset="UTF-8"' });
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

function report(key: string, resource: Resource, body: string): Response {
  const query = parseXml(body);
  if (!query) return reply(400, "The body isn't valid XML.");
  const wanted = requestedProps(query);
  const reminders = resource.children?.() ?? [];

  switch (`${query.namespaceURI} ${query.localName}`) {
    case `${DAV} sync-collection`:
      return syncReport(key, elements(query, DAV, "sync-token")[0]?.textContent?.trim() ?? "", wanted);
    case `${CALDAV} calendar-multiget`: {
      const byHref = new Map(reminders.map((each) => [each.href, each]));
      return xmlReply(
        elements(query, DAV, "href").map((el) => {
          const path = pathOf(el.textContent ?? "");
          const name = fileName(path.split("/").at(-1) ?? "");
          // Clients may escape a name differently from us, so compare what it stands for.
          const found = name !== null && path.startsWith(listHref(key)) ? byHref.get(reminderHref(key, name)) : undefined;
          return found ? propResponse(path, found.props, wanted) : missingResponse(path);
        }),
      );
    }
    case `${CALDAV} calendar-query`: {
      const components = elements(query, CALDAV, "comp-filter").map((el) => el.getAttribute("name"));
      const onlyOthers = components.some((name) => name !== "VCALENDAR") && !components.includes("VTODO");
      return xmlReply(onlyOthers ? [] : reminders.map((each) => propResponse(each.href, each.props, wanted)));
    }
  }
  return errorReply("supported-report");
}

/** Everything that changed since the token, or everything there is without one. */
function syncReport(key: string, token: string, wanted: PropName[] | null): Response {
  const since = token === "" ? "0" : /^urn:habit:sync:(\d{1,15})$/.exec(token)?.[1];
  const changes = since === undefined ? null : changesSince(key, Number(since));
  if (!changes) return errorReply("valid-sync-token");
  return xmlReply(
    [
      ...changes.changed.map((reminder) => {
        const { href, props: all } = item(key, reminder);
        return propResponse(href, withoutData(all, wanted), wanted);
      }),
      ...changes.gone.map((name) => missingResponse(reminderHref(key, name))),
    ],
    `${SYNC_TOKEN}${changes.seq}`,
  );
}

function move(request: Request, { key, name, reminder }: Target, tokenId: number): Response {
  if (!key || !name || !reminder) return reply(404);
  const target = find(pathOf(request.headers.get("destination") ?? ""));
  if (!target.key || !target.name) return reply(403, "Reminders can only be moved to another list.");
  if (target.reminder) return reply(412, "There is already a reminder there.");
  moveReminder(key, name, target.key, tokenId);
  return reply(201);
}

function answer(request: Request, body: string): Response {
  const token = authenticate(request);
  if (token instanceof Response) return token;
  if (request.method === "OPTIONS") return reply(200, null, { Allow: ALLOW });
  const target = find(new URL(request.url).pathname);
  const { key, name, resource, reminder } = target;

  // These work on reminders only: lists are made, renamed and deleted in the app.
  if (["PUT", "DELETE", "MOVE", "MKCALENDAR", "MKCOL"].includes(request.method)) {
    if (!key || !name) return reply(403, "Lists are changed in the app.");
    switch (request.method) {
      case "PUT": {
        const precondition = { ifMatch: request.headers.get("if-match"), ifNoneMatch: request.headers.get("if-none-match") };
        // No ETag: the stored reminder isn't exactly the one that was sent, so it has to be fetched again.
        return reply(saveReminder(key, name, body, precondition, token.id) === "created" ? 201 : 204);
      }
      case "DELETE":
        removeReminder(key, name, token.id);
        return reply(204);
      case "MOVE":
        return move(request, target, token.id);
    }
    return reply(403, "Lists are added in the app.");
  }

  if (!resource) return reply(404);
  switch (request.method) {
    case "PROPFIND": {
      const xml = body.trim() === "" ? null : parseXml(body);
      if (!xml && body.trim() !== "") return reply(400, "The body isn't valid XML.");
      return propfind(request, resource, requestedProps(xml));
    }
    case "PROPPATCH":
      return xmlReply([refusedResponse(resource.href, requestedProps(parseXml(body)) ?? [])]);
    case "REPORT":
      if (key && !name) return report(key, resource, body);
      break;
    case "GET":
    case "HEAD":
      if (!reminder) break;
      return reply(200, request.method === "HEAD" ? null : reminder.document, { "Content-Type": TODO_TYPE, ETag: reminder.etag });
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
      response = reply(STATUS[error.code], error.message);
    } else {
      reportError(`[dav] ${request.method} failed`, error);
      response = reply(500);
    }
  }
  if (process.env.NODE_ENV !== "test") logRequest(request, body, response.status);
  return response;
}
