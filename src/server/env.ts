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
  /** Null without a key: the Solana wallet can't be synced then. */
  get heliusKey(): string | null {
    return process.env.HELIUS_API_KEY?.trim() || null;
  },
  /** Only the tests point these two somewhere else. */
  get heliusUrl(): string {
    return process.env.HELIUS_URL || "https://mainnet.helius-rpc.com/";
  },
  get solRatesUrl(): string {
    return process.env.SOL_RATES_URL || "https://api.exchange.coinbase.com/products/SOL-EUR/candles";
  },
  /** The economic calendar for this week. "off": the Trading tab has no news. */
  get newsFeedUrl(): string | null {
    const url = process.env.NEWS_FEED_URL?.trim() || "https://nfs.faireconomy.media/ff_calendar_thisweek.json";
    return url === "off" ? null : url;
  },
  /** Open Library, for a book's details and cover. "off": they're typed in. Only the tests point these two somewhere else. */
  get booksUrl(): string | null {
    const url = process.env.BOOKS_URL?.trim() || "https://openlibrary.org";
    return url === "off" ? null : url;
  },
  get bookCoversUrl(): string {
    return process.env.BOOKS_URL?.trim() || "https://covers.openlibrary.org";
  },
  /** TVmaze, for a show's details and poster, and Wikipedia, for a film's or a game's. "off": they're typed in. */
  get showsUrl(): string | null {
    const url = process.env.TVMAZE_URL?.trim() || "https://api.tvmaze.com";
    return url === "off" ? null : url;
  },
  get wikipediaUrl(): string | null {
    const url = process.env.WIKIPEDIA_URL?.trim() || "https://en.wikipedia.org";
    return url === "off" ? null : url;
  },
  /** TMDB's read access token, for films and shows. Null without one, and always in the demo: TVmaze and Wikipedia are asked then. */
  get tmdbToken(): string | null {
    return this.demo ? null : process.env.TMDB_TOKEN?.trim() || null;
  },
  /** Only the tests point these two somewhere else. */
  get tmdbUrl(): string {
    return process.env.TMDB_URL || "https://api.themoviedb.org";
  },
  get tmdbImagesUrl(): string {
    return process.env.TMDB_URL || "https://image.tmdb.org";
  },
  /** ScentVerdict's MCP server, for a perfume's notes, strength and year, and Scento when it has nothing. "off": they're typed in, or Claude finds them. */
  get perfumesUrl(): string | null {
    const url = process.env.PERFUMES_URL?.trim() || "https://scentverdict.com/mcp";
    return url === "off" ? null : url;
  },
  get scentoUrl(): string | null {
    const url = process.env.SCENTO_URL?.trim() || "https://www.scento.com/api/perfume/v1";
    return url === "off" ? null : url;
  },
  /** Daily exchange rates for the position size calculator. Only the tests point this somewhere else. */
  get fxRatesUrl(): string {
    return process.env.FX_RATES_URL || "https://api.frankfurter.dev/v1/latest?base=EUR";
  },
  /** The YouTube Data API, which lists a playlist's videos. Null without a key: Claude adds them then. */
  get youtubeKey(): string | null {
    return process.env.YOUTUBE_API_KEY?.trim() || null;
  },
  /** Only the tests point these two somewhere else. */
  get youtubeUrl(): string {
    return process.env.YOUTUBE_URL || "https://www.googleapis.com/youtube/v3";
  },
  get youtubeImagesUrl(): string {
    return process.env.YOUTUBE_URL || "https://i.ytimg.com";
  },
  /** Massive (formerly Polygon.io), for the candles around a forex trade. Null without a key: a trade shows its levels only. */
  get massiveKey(): string | null {
    return process.env.MASSIVE_API_KEY?.trim() || null;
  },
  /** Only the tests point this somewhere else. */
  get massiveUrl(): string {
    return process.env.MASSIVE_URL || "https://api.massive.com";
  },
  /** 17TRACK, which follows parcels. Null without a key: they're kept by hand. */
  get track17Key(): string | null {
    return process.env.TRACK17_API_KEY?.trim() || null;
  },
  /** Only the tests point this somewhere else. */
  get track17Url(): string {
    return process.env.TRACK17_URL || "https://api.17track.net";
  },
  /** The storage account with the nightly backups, in its container "backups". Null anywhere but on the server. */
  get backupAccount(): string | null {
    return process.env.BACKUP_ACCOUNT?.trim() || null;
  },
  /** Only the tests set it: a weekend or a holiday is then a day like any other, so they pass on every day. */
  get tradesEveryDay(): boolean {
    return process.env.TRADES_EVERY_DAY === "1";
  },
  /** The public demo, which holds made-up data only: see demo.ts. */
  get demo(): boolean {
    return process.env.DEMO_MODE === "1";
  },
  get isProduction() {
    return process.env.NODE_ENV === "production";
  },
};
