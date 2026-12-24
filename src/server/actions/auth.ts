"use server";

import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { z } from "zod";
import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/server";
import { getDb } from "@/db/client";
import { passkeys, users } from "@/db/schema";
import { MIN_PASSWORD_LENGTH, hashPassword, verifyPassword } from "@/server/auth/password";
import { attemptsLeft, clearFailures, clientIp, lockedForMinutes, recordFailure } from "@/server/auth/rate-limit";
import {
  createSession,
  destroyOtherSessions,
  destroySession,
  requireUser,
} from "@/server/auth/session";
import { storeChallenge, takeChallenge, webauthnConfig } from "@/server/auth/webauthn";
import { env } from "@/server/env";
import { fail, type ActionResult } from "./result";

export type LoginState = { error?: string };

/** Only same-site relative paths, so ?next= can't send you elsewhere. */
function safeNext(value: FormDataEntryValue | null): string {
  const next = typeof value === "string" ? value : "";
  return next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/";
}

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const ip = await clientIp();
  const wait = lockedForMinutes(ip);
  if (wait > 0) return { error: `Too many attempts. Try again in ${wait} min.` };

  const password = formData.get("password");
  const user = getDb().select().from(users).limit(1).get();
  const valid =
    typeof password === "string" && !!user && (await verifyPassword(user.passwordHash, password));
  if (!valid || !user) {
    recordFailure(ip);
    const left = attemptsLeft(ip);
    return {
      error:
        left === 0
          ? `Wrong password. Try again in ${lockedForMinutes(ip)} min.`
          : `Wrong password. ${left} ${left === 1 ? "try" : "tries"} left, then a 15-minute pause.`,
    };
  }

  clearFailures(ip);
  await createSession(user.id);
  redirect(safeNext(formData.get("next")));
}

/** The demo's sign-in: anyone may come in, because everything in it is made up. Refused everywhere else. */
export async function openDemo(_prev: null, formData: FormData): Promise<null> {
  if (!env.demo) redirect("/login");
  await createSession(getDb().select({ id: users.id }).from(users).limit(1).get()!.id);
  redirect(safeNext(formData.get("next")));
}

export async function logout(): Promise<void> {
  await destroySession();
  redirect("/login");
}

export async function passkeyLoginOptions(): Promise<PublicKeyCredentialRequestOptionsJSON> {
  // Discoverable credentials: no allowCredentials, so the login page reveals nothing.
  const options = await generateAuthenticationOptions({
    rpID: webauthnConfig.rpID,
    userVerification: "preferred",
  });
  await storeChallenge("login", options.challenge);
  return options;
}

/** Returns where to go next, so the page can show that it worked first. */
export async function passkeyLogin(
  response: AuthenticationResponseJSON,
  next: string,
): Promise<ActionResult<string>> {
  const ip = await clientIp();
  if (lockedForMinutes(ip) > 0) return fail("Too many attempts. Try again later.");

  const challenge = await takeChallenge("login");
  if (!challenge) return fail("The passkey request expired. Try again.");

  const db = getDb();
  const passkey = db.select().from(passkeys).where(eq(passkeys.credentialId, response.id)).get();
  if (!passkey) {
    recordFailure(ip);
    return fail("This passkey isn't registered.");
  }

  try {
    const { verified, authenticationInfo } = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: webauthnConfig.origin,
      expectedRPID: webauthnConfig.rpID,
      credential: {
        id: passkey.credentialId,
        publicKey: new Uint8Array(passkey.publicKey),
        counter: passkey.counter,
        transports: passkey.transports ? JSON.parse(passkey.transports) : undefined,
      },
    });
    if (!verified) throw new Error("not verified");
    db.update(passkeys)
      .set({ counter: authenticationInfo.newCounter })
      .where(eq(passkeys.id, passkey.id))
      .run();
  } catch {
    recordFailure(ip);
    return fail("Passkey sign-in failed.");
  }

  clearFailures(ip);
  await createSession(passkey.userId);
  return { ok: true, data: safeNext(next) };
}

const changePasswordSchema = z
  .object({
    current: z.string().min(1, "Enter your current password."),
    next: z.string().min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters.`),
    confirm: z.string(),
  })
  .refine((v) => v.next === v.confirm, { message: "The new passwords don't match." });

export async function changePassword(input: {
  current: string;
  next: string;
  confirm: string;
}): Promise<ActionResult> {
  const user = await requireUser();
  if (env.demo) return fail("The demo has no password to change.");
  const parsed = changePasswordSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);

  const db = getDb();
  const row = db.select().from(users).where(eq(users.id, user.id)).get();
  if (!row || !(await verifyPassword(row.passwordHash, parsed.data.current))) {
    return fail("Your current password is wrong.");
  }
  db.update(users)
    .set({ passwordHash: await hashPassword(parsed.data.next) })
    .where(eq(users.id, user.id))
    .run();
  await destroyOtherSessions(user.id);
  return { ok: true };
}
