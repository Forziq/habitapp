// Error reports leave the server, so anything that could sign someone in or say who
// they are is taken out first: tokens, sign-in codes in query strings, email addresses,
// cookies, request bodies and the IP address. Used on the server and in the browser.

/** Tokens, session ids and calendar links are 32 random bytes: 43 base64url characters. */
const SECRET = /[A-Za-z0-9_-]{40,}/g;
const BEARER = /\b(Bearer|Basic)\s+\S+/gi;
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
/** A URL or path followed by a query string. The query (OAuth codes, states) is dropped. */
const QUERY = /((?:https?:\/\/[^\s"'<>?#]+)|(?:\/[\w\-.~%/[\]]*))\?[^\s"'<>#]*/g;

export function scrubText(text: string): string {
  return text.replace(BEARER, "$1 [secret]").replace(QUERY, "$1").replace(SECRET, "[secret]").replace(EMAIL, "[email]");
}

/**
 * Fields that hold no user data and must stay exact: the release is a commit hash, and file
 * names in stack traces (long bundler chunk names) are how source maps are found.
 */
const KEEP = new Set(["release", "dist", "debug_meta", "sdk", "filename", "abs_path", "module", "function", "event_id", "trace_id", "span_id", "parent_span_id"]);

/** Every string in a value, scrubbed, without changing its shape. */
export function scrubDeep<T>(value: T, depth = 0): T {
  if (typeof value === "string") return scrubText(value) as T;
  if (depth > 12 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => scrubDeep(item, depth + 1)) as T;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) out[key] = KEEP.has(key) ? item : scrubDeep(item, depth + 1);
  return out as T;
}

type Scrubbable = {
  request?: { cookies?: unknown; data?: unknown; query_string?: unknown; headers?: Record<string, string> };
  user?: unknown;
};

/** For Sentry's beforeSend and beforeSendTransaction. */
export function scrubEvent<T extends Scrubbable>(event: T): T {
  const scrubbed = scrubDeep(event);
  if (scrubbed.request) {
    const { headers } = scrubbed.request;
    delete scrubbed.request.cookies;
    delete scrubbed.request.data;
    delete scrubbed.request.query_string;
    scrubbed.request.headers = headers?.["user-agent"] ? { "user-agent": headers["user-agent"] } : {};
  }
  delete scrubbed.user;
  return scrubbed;
}

/** Span attributes that say who made a request or carry its secrets. */
const DROPPED_ATTRIBUTE = /^(http\.request\.header\.(?!user-agent$)|url\.query$|user\.|client\.address$)/;

/** For Sentry's beforeSendSpan: traces go out as separate spans, which beforeSend never sees. */
export function scrubSpan<T extends { name: string; attributes?: Record<string, unknown> }>(span: T): T {
  const attributes = Object.fromEntries(Object.entries(span.attributes ?? {}).filter(([key]) => !DROPPED_ATTRIBUTE.test(key)));
  return { ...span, name: scrubText(span.name), attributes: scrubDeep(attributes) };
}

/**
 * Breadcrumbs that might quote a habit or task (clicked labels, typed text, console lines) are
 * dropped; page changes and requests stay, with their URLs scrubbed.
 */
export function keepBreadcrumb<T extends { category?: string }>(breadcrumb: T): T | null {
  const category = breadcrumb.category ?? "";
  if (category === "console" || category.startsWith("ui.")) return null;
  return scrubDeep(breadcrumb);
}
