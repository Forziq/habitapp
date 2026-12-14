import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { env } from "@/server/env";

// Encrypts what the database has to keep but a copy of it shouldn't give away (AES-256-GCM).
// The key comes from SESSION_SECRET, which isn't in the database or its backups.

const IV_BYTES = 12;
const TAG_BYTES = 16;

function key(purpose: string): Buffer {
  return Buffer.from(hkdfSync("sha256", env.sessionSecret, "", `habit ${purpose}`, 32));
}

/** `purpose` keeps different kinds of secrets apart: each has its own key. */
export function seal(text: string, purpose: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key(purpose), iv);
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

/** The text, or null if it was changed or sealed with another SESSION_SECRET. */
export function unseal(sealed: string, purpose: string): string | null {
  try {
    const data = Buffer.from(sealed, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key(purpose), data.subarray(0, IV_BYTES), { authTagLength: TAG_BYTES });
    decipher.setAuthTag(data.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    return Buffer.concat([decipher.update(data.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
