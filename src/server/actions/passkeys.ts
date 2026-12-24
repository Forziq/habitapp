"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  type PublicKeyCredentialCreationOptionsJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { getDb } from "@/db/client";
import { passkeys } from "@/db/schema";
import { requireUser } from "@/server/auth/session";
import { storeChallenge, takeChallenge, webauthnConfig } from "@/server/auth/webauthn";
import { env } from "@/server/env";
import { fail, type ActionResult } from "./result";

const nameSchema = z.string().trim().min(1, "Give the passkey a name.").max(60);

export async function passkeyRegistrationOptions(): Promise<PublicKeyCredentialCreationOptionsJSON> {
  const user = await requireUser();
  const existing = getDb()
    .select({ credentialId: passkeys.credentialId, transports: passkeys.transports })
    .from(passkeys)
    .where(eq(passkeys.userId, user.id))
    .all();

  const options = await generateRegistrationOptions({
    rpName: webauthnConfig.rpName,
    rpID: webauthnConfig.rpID,
    userName: user.username,
    userID: new TextEncoder().encode(`user-${user.id}`),
    attestationType: "none",
    excludeCredentials: existing.map((p) => ({
      id: p.credentialId,
      transports: p.transports ? JSON.parse(p.transports) : undefined,
    })),
    authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
  });
  await storeChallenge("register", options.challenge);
  return options;
}

export async function registerPasskey(
  response: RegistrationResponseJSON,
  name: string,
): Promise<ActionResult> {
  const user = await requireUser();
  if (env.demo) return fail("The demo has no passkeys.");
  const parsedName = nameSchema.safeParse(name);
  if (!parsedName.success) return fail(parsedName.error.issues[0].message);

  const challenge = await takeChallenge("register");
  if (!challenge) return fail("The passkey request expired. Try again.");

  try {
    const { verified, registrationInfo } = await verifyRegistrationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: webauthnConfig.origin,
      expectedRPID: webauthnConfig.rpID,
    });
    if (!verified) return fail("The passkey couldn't be verified.");

    const { credential } = registrationInfo;
    getDb()
      .insert(passkeys)
      .values({
        userId: user.id,
        credentialId: credential.id,
        publicKey: Buffer.from(credential.publicKey),
        counter: credential.counter,
        transports: credential.transports ? JSON.stringify(credential.transports) : null,
        name: parsedName.data,
      })
      .run();
  } catch {
    return fail("The passkey couldn't be saved.");
  }
  revalidatePath("/settings", "layout");
  return { ok: true };
}

export async function renamePasskey(id: number, name: string): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = nameSchema.safeParse(name);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  getDb()
    .update(passkeys)
    .set({ name: parsed.data })
    .where(and(eq(passkeys.id, id), eq(passkeys.userId, user.id)))
    .run();
  revalidatePath("/settings", "layout");
  return { ok: true };
}

export async function removePasskey(id: number): Promise<ActionResult> {
  const user = await requireUser();
  getDb()
    .delete(passkeys)
    .where(and(eq(passkeys.id, id), eq(passkeys.userId, user.id)))
    .run();
  revalidatePath("/settings", "layout");
  return { ok: true };
}
