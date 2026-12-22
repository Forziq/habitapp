"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { pushSubscriptions } from "@/db/schema";
import { requireUser } from "@/server/auth/session";
import { pushEnabled, sendToAllDevices } from "@/server/push";
import { fail, type ActionResult } from "./result";
import { id } from "@/server/services/validation";

const subscriptionInput = z.object({
  endpoint: z.url({ protocol: /^https$/ }).max(2048),
  keys: z.object({
    p256dh: z.string().min(1).max(256),
    auth: z.string().min(1).max(256),
  }),
  label: z.string().trim().max(60).default(""),
});

export type SubscriptionInput = z.input<typeof subscriptionInput>;

/** Saves this device's push subscription (or refreshes its keys if the endpoint is known). */
export async function savePushSubscription(input: SubscriptionInput): Promise<ActionResult> {
  await requireUser();
  if (!pushEnabled()) return fail("Notifications aren't set up on the server.");
  const parsed = subscriptionInput.safeParse(input);
  if (!parsed.success) return fail("This device returned an invalid subscription.");
  const { endpoint, keys, label } = parsed.data;
  getDb()
    .insert(pushSubscriptions)
    .values({ endpoint, p256dh: keys.p256dh, auth: keys.auth, deviceLabel: label })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: { p256dh: keys.p256dh, auth: keys.auth, deviceLabel: label },
    })
    .run();
  revalidatePath("/settings", "layout");
  return { ok: true };
}

export async function removePushSubscription(subscriptionId: number): Promise<ActionResult> {
  await requireUser();
  if (!id.safeParse(subscriptionId).success) return fail("Unknown device.");
  getDb().delete(pushSubscriptions).where(eq(pushSubscriptions.id, subscriptionId)).run();
  revalidatePath("/settings", "layout");
  return { ok: true };
}

export async function sendTestNotification(): Promise<ActionResult<{ sent: number }>> {
  await requireUser();
  if (!pushEnabled()) return fail("Notifications aren't set up on the server.");
  const result = await sendToAllDevices({
    title: "Test notification",
    body: "Notifications from Life OS are working.",
    url: "/settings",
    tag: "test",
  });
  revalidatePath("/settings", "layout");
  if (result.sent === 0) return fail("No device received it. Enable notifications on this device first.");
  return { ok: true, data: { sent: result.sent } };
}
