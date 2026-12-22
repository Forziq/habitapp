function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

export const env = {
  get appUrl() {
    return process.env.APP_URL ?? "http://localhost:3000";
  },
  get rpId() {
    return process.env.RP_ID ?? "localhost";
  },
  get sessionSecret() {
    const secret = required("SESSION_SECRET");
    if (secret.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters");
    return secret;
  },
  /** Web Push keys, or null when they aren't configured (push is then off). */
  get vapid(): { publicKey: string; privateKey: string; subject: string } | null {
    const publicKey = process.env.VAPID_PUBLIC_KEY;
    const privateKey = process.env.VAPID_PRIVATE_KEY;
    if (!publicKey || !privateKey) return null;
    return { publicKey, privateKey, subject: process.env.VAPID_SUBJECT || this.appUrl };
  },
  /** Where sign-in may send an app back to. Only Claude by default. */
  get oauthRedirectHosts(): string[] {
    return (process.env.OAUTH_REDIRECT_HOSTS || "claude.ai,claude.com").split(",").map((host) => host.trim().toLowerCase()).filter(Boolean);
  },
  /** Null without a key: everything about OpenRouter is then hidden. */
  get openRouterKey(): string | null {
    return process.env.OPENROUTER_API_KEY?.trim() || null;
  },
  get openRouterModel(): string | null {
    return process.env.OPENROUTER_MODEL?.trim() || null;
  },
  /** Only the tests point this somewhere else. */
  get openRouterUrl(): string {
    return process.env.OPENROUTER_URL || "https://openrouter.ai/api/v1";
  },
  get isProduction() {
    return process.env.NODE_ENV === "production";
  },
};
