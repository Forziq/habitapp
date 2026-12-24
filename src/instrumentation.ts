import * as Sentry from "@sentry/nextjs";
import { sentryDsn, sentryOptions } from "@/lib/sentry";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;
  // The browser sends its reports here (the tunnel), and this server passes them on to Sentry,
  // so content blockers don't drop them and the page needs no other address in its CSP.
  if (sentryDsn) Sentry.init({ ...sentryOptions, integrations: [Sentry.serveTunnelIntegration()] });
  if (process.env.DEMO_MODE === "1") {
    const { assertDemoIsApart, startDemoReset } = await import("@/server/demo");
    assertDemoIsApart();
    return startDemoReset();
  }
  const { startScheduler } = await import("@/server/scheduler");
  startScheduler();
}

export const onRequestError = Sentry.captureRequestError;
