import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { env } from "@/server/env";

// The current WebAuthn challenge lives in a short-lived, HMAC-signed cookie,
// so the server stays stateless and the client can't choose its own challenge.
const CHALLENGE_COOKIE = "habit_webauthn";
const CHALLENGE_TTL_MS = 5 * 60_000;

type Purpose = "register" | "login";

function sign(payload: string): string {
  return createHmac("sha256", env.sessionSecret).update(payload).digest("base64url");
}

export async function storeChallenge(purpose: Purpose, challenge: string): Promise<void> {
  const payload = `${purpose}.${challenge}.${Date.now() + CHALLENGE_TTL_MS}`;
  (await cookies()).set(CHALLENGE_COOKIE, `${payload}.${sign(payload)}`, {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: "strict",
    path: "/",
    maxAge: CHALLENGE_TTL_MS / 1000,
  });
}

/** Returns the stored challenge for this purpose (once), or null. */
export async function takeChallenge(purpose: Purpose): Promise<string | null> {
  const store = await cookies();
  const raw = store.get(CHALLENGE_COOKIE)?.value;
  store.delete(CHALLENGE_COOKIE);
  if (!raw) return null;

  const parts = raw.split(".");
  if (parts.length !== 4) return null;
  const [p, challenge, expires, signature] = parts;
  const expected = Buffer.from(sign(`${p}.${challenge}.${expires}`));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  if (p !== purpose || Number(expires) < Date.now()) return null;
  return challenge;
}

export const webauthnConfig = {
  rpName: "Life OS",
  get rpID() {
    return env.rpId;
  },
  get origin() {
    return new URL(env.appUrl).origin;
  },
};
