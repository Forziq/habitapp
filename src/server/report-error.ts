import * as Sentry from "@sentry/nextjs";

/** For errors that are caught and answered (a 500, a skipped refresh): logs them and reports them to Sentry. */
export function reportError(message: string, error: unknown) {
  console.error(message, error);
  Sentry.captureException(error, { extra: { message } });
}
