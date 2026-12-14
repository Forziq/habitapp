import dns from "node:dns";
import https from "node:https";
import { isIP, type LookupFunction } from "node:net";
import ipaddr from "ipaddr.js";

// Downloads a calendar from a link the user gave. The server runs in a cloud network, so a link
// must never reach anything but the public internet: https on the normal port, and every address
// is checked at the moment of connecting, after DNS and after each redirect.

const MAX_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;

/** Why it didn't work, in words for the user. Never contains the link. */
export class CalendarFetchError extends Error {}

/** An ordinary internet address: not private, local, reserved, or another address in disguise. */
export function isPublicAddress(address: string): boolean {
  if (!ipaddr.isValid(address)) return false;
  const parsed = ipaddr.parse(address);
  if (parsed.range() !== "unicast") return false;
  // All of today's public IPv6 starts with the bits 001.
  return parsed.kind() === "ipv4" || parsed.toByteArray()[0] >> 5 === 1;
}

const NOT_ALLOWED = "That address can't be used. Calendar links are public https addresses.";

const publicLookup: LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, []);
    if (addresses.length === 0 || addresses.some(({ address }) => !isPublicAddress(address))) {
      return callback(new CalendarFetchError(NOT_ALLOWED), []);
    }
    if (options.all) callback(null, addresses);
    else callback(null, addresses[0].address, addresses[0].family);
  });
};

/** A link as it can be fetched, or an error. webcal: is what calendar apps call https. */
export function calendarUrl(link: string): URL {
  let url: URL;
  try {
    url = new URL(link.trim().replace(/^webcals?:/i, "https:"));
  } catch {
    throw new CalendarFetchError("That isn't a link. It starts with https:// or webcal://.");
  }
  if (url.protocol !== "https:") throw new CalendarFetchError("Use a link that starts with https:// or webcal://.");
  if (url.port !== "" || url.username !== "" || url.password !== "" || isIP(url.hostname.replace(/^\[|\]$/g, "")) !== 0) {
    throw new CalendarFetchError(NOT_ALLOWED);
  }
  url.hash = "";
  return url;
}

type Answer = { redirect: string } | { body: string };

function get(url: URL, signal: AbortSignal): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const request = https.get(
      url,
      { lookup: publicLookup, signal, agent: false, headers: { Accept: "text/calendar", "Accept-Encoding": "identity", "User-Agent": "Habit calendar reader" } },
      (response) => {
        const status = response.statusCode ?? 0;
        const { location } = response.headers;
        const refuse = (message: string) => {
          reject(new CalendarFetchError(message));
          response.destroy();
        };
        if (status >= 300 && status < 400 && location) {
          resolve({ redirect: location });
          response.destroy();
          return;
        }
        if (status === 401 || status === 403 || status === 404 || status === 410) return refuse("The calendar isn't there any more, or the link has been reset.");
        if (status !== 200) return refuse(`The calendar's server answered with an error (${status}).`);
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_BYTES) refuse("The calendar is too big to read (over 5 MB).");
          else chunks.push(chunk);
        });
        response.on("end", () => resolve({ body: Buffer.concat(chunks).toString("utf8") }));
        response.on("error", reject);
      },
    );
    request.on("error", reject);
  });
}

/** The calendar's text. Throws a CalendarFetchError. */
export async function fetchCalendar(link: string): Promise<string> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let url = calendarUrl(link);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const answer = await get(url, signal);
      if ("body" in answer) return answer.body;
      url = calendarUrl(new URL(answer.redirect, url).href);
    }
  } catch (error) {
    if (error instanceof CalendarFetchError) throw error;
    throw new CalendarFetchError(signal.aborted ? "The calendar's server took too long to answer." : "The calendar's server couldn't be reached.");
  }
  throw new CalendarFetchError("The link redirects too many times.");
}
