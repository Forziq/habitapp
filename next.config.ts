import type { NextConfig } from "next";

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
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: [{ key: "Content-Security-Policy", value: contentSecurityPolicy }] }];
  },
  // CalDAV collections end in a slash, and Reminders doesn't expect to be redirected away from them.
  skipTrailingSlashRedirect: true,
  async redirects() {
    return [{ source: "/.well-known/caldav", destination: "/dav/", statusCode: 301 }];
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
  },
  serverExternalPackages: ["better-sqlite3", "argon2"],
  outputFileTracingIncludes: {
    "/**": ["./drizzle/**/*"],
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

export default nextConfig;
