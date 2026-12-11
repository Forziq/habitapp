import { eq } from "drizzle-orm";
import { sendNotification, setVapidDetails, WebPushError } from "web-push";
import { getDb } from "@/db/client";
import { pushSubscriptions } from "@/db/schema";
import { env } from "@/server/env";

export type PushPayload = { title: string; body: string; url: string; tag?: string };

export type SendResult = { sent: number; failed: number; removed: number };

let configured = false;

function configure(): boolean {
  if (configured) return true;
  const vapid = env.vapid;
  if (!vapid) return false;
  setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  configured = true;
  return true;
}

export function pushEnabled(): boolean {
  return env.vapid !== null;
}

/** Sends to every saved device. Subscriptions the push service has dropped (404/410) are deleted. */
export async function sendToAllDevices(payload: PushPayload): Promise<SendResult> {
  const result: SendResult = { sent: 0, failed: 0, removed: 0 };
  if (!configure()) return result;

  const db = getDb();
  const subs = db.select().from(pushSubscriptions).all();
  const body = JSON.stringify(payload);

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          body,
          { TTL: 60 * 60, urgency: "high", timeout: 10_000 },
        );
        result.sent += 1;
      } catch (error) {
        if (error instanceof WebPushError && (error.statusCode === 404 || error.statusCode === 410)) {
          db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id)).run();
          result.removed += 1;
        } else {
          result.failed += 1;
          const status = error instanceof WebPushError ? error.statusCode : "network";
          console.error(`[push] send to device ${sub.id} failed (${status})`);
        }
      }
    }),
  );
  return result;
}
