import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

// Everything is served from this origin. Next.js inlines its bootstrap scripts,
// hence 'unsafe-inline'; dev mode also needs 'unsafe-eval' for fast refresh.
const isDev = process.env.NODE_ENV !== "production";
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  // The player on a video's page, and nothing else from there: no script of YouTube's runs on this site. 'self' is for the
  // pages Claude designs, and keeps them from taking their frame anywhere else.
  "frame-src 'self' https://www.youtube-nocookie.com",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  async headers() {
    // A page Claude designed brings a stricter policy of its own (api/media-page), and two of them would add up.
    return [{ source: "/((?!api/media-page/).*)", headers: [{ key: "Content-Security-Policy", value: contentSecurityPolicy }] }];
  },
  // CalDAV collections end in a slash, and Reminders doesn't expect to be redirected away from them.
  skipTrailingSlashRedirect: true,
  async redirects() {
    return [
      { source: "/.well-known/caldav", destination: "/dav/", statusCode: 301 },
      // Where the Chrome extension's "Edit in journal" links go.
      { source: "/extension", destination: "/settings/solana", permanent: false },
    ];
  },
  async rewrites() {
    // Route handlers refuse WebDAV methods such as PROPFIND; an API route takes any method.
    return [{ source: "/dav/:path*", destination: "/api/dav/:path*" }];
  },
  output: "standalone",
  experimental: {
    // Tab links prefetch in full and are kept for a minute, so switching tabs needs no server
    // round trip. Every server action revalidates the layout, which clears this cache.
    staleTimes: { static: 60 },
    // A trading CSV can be up to 5 MB.
    serverActions: { bodySizeLimit: "6mb" },
  },
  serverExternalPackages: ["better-sqlite3", "argon2", "sharp"],
  outputFileTracingIncludes: {
    "/**": ["./drizzle/**/*", "./integrations/scriptable/countdown-widget.js", "./integrations/page-kit/*"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

// Source maps go to Sentry only when CI passes a token to the Docker build; the browser ones are
// then deleted, so they are never served.
export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  release: { name: process.env.SENTRY_RELEASE, setCommits: false },
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
  bundleSizeOptimizations: { excludeDebugStatements: true },
  telemetry: false,
  silent: !process.env.CI,
});
