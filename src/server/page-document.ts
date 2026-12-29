// Puts a page Claude designed together: the kit first, then the design as it was saved (api/media-page).
import { readFile } from "node:fs/promises";
import path from "node:path";
import { lookCss, lookFor, NEEDS, rightLooks, type Look, type PageKind } from "@/lib/page-design";
import { env } from "./env";

const KIT = path.join("integrations", "page-kit");
let kit: Promise<{ script: string; style: string }> | null = null;
function readKit() {
  const read = Promise.all(["kit.js", "kit.css"].map((name) => readFile(path.join(process.cwd(), KIT, name), "utf8"))).then(([script, style]) => ({ script, style }));
  // Changed on disk while it's being worked on.
  if (!env.isProduction) return read;
  return (kit ??= read);
}

/**
 * What a design may do: run its own script and style, show the app's signed pictures and use Google Fonts. The app's
 * address is written out, because Safari doesn't match 'self' in a frame without an origin (WebKit bug 223848).
 */
export function designPolicy(): Record<string, string> {
  const app = new URL(env.appUrl).origin;
  return {
    "Content-Security-Policy": [
      "sandbox allow-scripts",
      "default-src 'none'",
      "script-src 'unsafe-inline'",
      "style-src 'unsafe-inline' https://fonts.googleapis.com",
      "font-src https://fonts.gstatic.com data:",
      `img-src ${app} data:`,
      "connect-src 'none'",
      "form-action 'none'",
      "base-uri 'none'",
      `frame-ancestors ${app}`,
    ].join("; "),
    "Referrer-Policy": "no-referrer",
  };
}

/** Fonts that are slow to come mustn't hold up the page: it's drawn in the fallback until they're there. */
const fontsLater = (html: string) => html.replace(/<link\b[^>]*\brel\s*=\s*["']?stylesheet["']?[^>]*>/gi, (tag) => tag.replace(/\s(?:media|onload)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "").replace(/\s*\/?>$/, ` media="print" onload="this.media='all'">`));

/** Numbers the design's scripts, so the kit can tell its errors from an extension's. Comments, and what a script or a style says, are left alone. */
function numbered(html: string): string {
  let count = 0;
  return html.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, (block, name?: string) => (name?.toLowerCase() === "script" ? block.replace(/^<script/i, `$& data-own="${++count}"`) : block));
}

export async function designDocument({ html, kind }: { html: string; kind: PageKind }, wanted: Look, calm: boolean): Promise<string> {
  const { script, style } = await readKit();
  const looks = rightLooks(html);
  const start = `<!doctype html><html lang="en-GB" data-look="${lookFor(looks, wanted)}"${calm ? " data-calm" : ""}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`;
  // The design's own <html> and <head> tags add to these when the browser reads them.
  return `${start}<style>${style}${lookCss(looks)}</style><script data-needs="${NEEDS[kind].join(" ")}">${script}</script>${numbered(fontsLater(html.replace(/<!doctype[^>]*>/i, "")))}`;
}
