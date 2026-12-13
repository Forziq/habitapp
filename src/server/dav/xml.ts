import { DOMParser, onErrorStopParsing, type Element, type Node } from "@xmldom/xmldom";

export const DAV = "DAV:";
export const CALDAV = "urn:ietf:params:xml:ns:caldav";
export const CALENDAR_SERVER = "http://calendarserver.org/ns/";
export const APPLE_ICAL = "http://apple.com/ns/ical/";

const PREFIXES: Record<string, string> = { [DAV]: "d", [CALDAV]: "c", [CALENDAR_SERVER]: "cs" };

export type PropName = { ns: string; name: string };
/** Ready-made XML for a property's value, by "namespace name". */
export type Props = Map<string, string>;

export const propKey = ({ ns, name }: PropName) => `${ns} ${name}`;

export function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/\r/g, "&#13;");
}

/** The root element of a request body, or null if the body isn't XML. */
export function parseXml(body: string): Element | null {
  try {
    return new DOMParser({ onError: onErrorStopParsing }).parseFromString(body, "text/xml").documentElement;
  } catch {
    return null;
  }
}

const isElement = (node: Node): node is Element => node.nodeType === 1;

export function elements(parent: Element, ns: string, name: string): Element[] {
  return [...parent.getElementsByTagNameNS(ns, name)];
}

/** The properties a request names, or null if it asks for all of them. */
export function requestedProps(root: Element | null): PropName[] | null {
  const prop = root && elements(root, DAV, "prop")[0];
  if (!prop) return null;
  return [...prop.childNodes].filter(isElement).map((el) => ({ ns: el.namespaceURI ?? "", name: el.localName ?? el.nodeName }));
}

function tag({ ns, name }: PropName, value: string): string {
  const prefix = PREFIXES[ns];
  if (prefix) return `<${prefix}:${name}>${value}</${prefix}:${name}>`;
  return `<x:${name} xmlns:x="${escapeXml(ns)}">${value}</x:${name}>`;
}

function propstat(content: string, status: string): string {
  return content && `<d:propstat><d:prop>${content}</d:prop><d:status>HTTP/1.1 ${status}</d:status></d:propstat>`;
}

/** What a resource says about the properties asked for: those it has, then those it doesn't. */
export function propResponse(href: string, props: Props, wanted: PropName[] | null): string {
  const names = wanted ?? [...props.keys()].map((key) => ({ ns: key.split(" ")[0], name: key.split(" ")[1] }));
  const found = names.filter((name) => props.has(propKey(name)));
  const missing = names.filter((name) => !props.has(propKey(name)));
  return response(
    href,
    propstat(found.map((name) => tag(name, props.get(propKey(name))!)).join(""), "200 OK") +
      propstat(missing.map((name) => tag(name, "")).join(""), "404 Not Found"),
  );
}

/** The answer to PROPPATCH: nothing can be changed. */
export function refusedResponse(href: string, names: PropName[]): string {
  return response(href, propstat(names.map((name) => tag(name, "")).join(""), "403 Forbidden"));
}

export function missingResponse(href: string): string {
  return response(href, "<d:status>HTTP/1.1 404 Not Found</d:status>");
}

function response(href: string, content: string): string {
  return `<d:response><d:href>${escapeXml(href)}</d:href>${content}</d:response>`;
}

export function multistatus(responses: string[], syncToken?: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>\n<d:multistatus xmlns:d="${DAV}" xmlns:c="${CALDAV}" xmlns:cs="${CALENDAR_SERVER}">${responses.join("")}${syncToken ? `<d:sync-token>${syncToken}</d:sync-token>` : ""}</d:multistatus>`;
}
