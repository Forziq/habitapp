import { keepBreadcrumb, scrubEvent, scrubSpan } from "@/lib/error-scrub";

/** Set at build time in CI. Without it (development, tests) nothing is sent anywhere. */
export const sentryDsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

/** Shared by the server and the browser. Every error is kept, one request in twenty is traced. */
export const sentryOptions = {
  dsn: sentryDsn,
  sampleRate: 1,
  tracesSampleRate: 0.05,
  sendDefaultPii: false,
  // Collect nothing that says who you are or what you wrote: no IP address, cookies, bodies, query
  // strings or MCP tool arguments. The scrubbers below catch tokens that are part of a path.
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: { request: { allow: ["user-agent"] }, response: false },
    httpBodies: [],
    urlQueryParams: false,
    mcp: { inputs: false, outputs: false },
    databaseQueryData: false,
  },
  beforeSend: scrubEvent,
  beforeSendTransaction: scrubEvent,
  beforeSendSpan: scrubSpan,
  beforeBreadcrumb: keepBreadcrumb,
};
