// What a design has to have before it goes live. The frame it runs in is what keeps it from doing harm: this is here so
// Claude hears at once what won't work, in words it can act on.
import { DESIGN_BYTES, LOOKS, looksOf, NAMED, NEEDS, unread, type PageKind } from "./page-design";

const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com(\/|$)/;
const OPEN_LINK = /<link\b[^>]*>/gi;
/** What the frame wouldn't run, or what would take the page out of it. */
const NOT_ALLOWED = ["iframe", "frame", "frameset", "object", "embed", "base", "form"] as const;

const counted = (html: string, name: string) => html.match(new RegExp(`<${name}(?=[\\s/>])`, "gi"))?.length ?? 0;
/** The page's own elements, without what stands inside a script, a style or a comment. */
export const bareHtml = (html: string) => html.replace(/<!--[\s\S]*?-->/g, "").replace(/(<(script|style)\b[^>]*>)[\s\S]*?<\/\2\s*>/gi, "$1</$2>");

/** Every address in it that isn't Google Fonts. The name of a drawing's language is written like one and isn't. */
function addresses(html: string): string[] {
  const plain = html.replace(/<!--[\s\S]*?-->/g, "").replace(/https?:\/\/www\.w3\.org\/[\w/#-]*/g, "");
  const whole = plain.match(/\b(?:https?|wss?|ftp):\/\/[^\s"'`)<>\\]+/gi) ?? [];
  const short = [...plain.matchAll(/(?:\b(?:src|href|srcset|poster|data|action)\s*=\s*["']?|url\(\s*["']?|@import\s+["'])(\/{1,2}[a-z0-9][^\s"')>]*)/gi)].map(([, address]) => address);
  return [...new Set([...whole, ...short])].filter((address) => !FONTS.test(address));
}

/** What is wrong with it, each in a sentence. Empty: it can go live. */
export function designFaults(html: string, kind: PageKind): string[] {
  const bytes = Buffer.byteLength(html);
  if (bytes > DESIGN_BYTES) return [`It is ${Math.ceil(bytes / 1024)} KB and may be ${DESIGN_BYTES / 1024} KB at most.`];
  const faults: string[] = [];
  const bare = bareHtml(html);

  for (const name of NEEDS[kind]) {
    const count = counted(bare, name);
    if (count === 0) faults.push(`<${name}> is missing. Write it in the HTML itself, not from a script.`);
    else if (count > 1) faults.push(`<${name}> is there ${count} times and may be there once.`);
  }
  const shadowed = Object.values(NEEDS).flat().filter((name, i, all) => all.indexOf(name) === i && !NEEDS[kind].includes(name) && counted(bare, name) > 0);
  if (shadowed.length > 0) faults.push(`${shadowed.map((name) => `<${name}>`).join(", ")} has nothing to show on this page. Take it out.`);

  for (const name of NOT_ALLOWED) if (counted(bare, name) > 0) faults.push(`<${name}> isn't allowed.`);
  if (/<meta\b[^>]*http-equiv/i.test(bare)) faults.push("A meta tag with http-equiv isn't allowed.");
  for (const [tag] of bare.matchAll(OPEN_LINK)) if (!/\bhref\s*=\s*["']?https:\/\/fonts\.(googleapis|gstatic)\.com/i.test(tag)) faults.push("A <link> may only be for Google Fonts.");
  if (/<script\b[^>]*\bsrc\s*=/i.test(bare)) faults.push("Scripts have to be written in the page, without src.");
  if (/@import/i.test(html)) faults.push("Load Google Fonts with a <link>, not with @import.");
  const others = addresses(html);
  if (others.length > 0) faults.push(`Nothing may come from another address but Google Fonts: ${others.slice(0, 5).join(", ")}. Posters and pictures come from <lo-card>, <lo-picture> and LO.data.`);

  const looks = looksOf(html);
  if (Object.keys(looks).length === 0) faults.push(`The named colours are missing: <meta name="look-light" content="${NAMED.map((name) => `#${name}`).join(" ")}"> and the same for look-dark.`);
  for (const look of LOOKS) {
    const colours = looks[look];
    if (colours === null) faults.push(`look-${look} needs four colours written like #1a2b3c: ${NAMED.join(", ")}.`);
    else if (colours) faults.push(...unread(look, colours));
  }
  if (new RegExp(`--(?:${NAMED.join("|")}|quiet)\\s*:`).test(html)) faults.push("Don't set --ground, --words, --accent, --on-accent or --quiet yourself: they come from the look tags. Use them with var().");
  return faults;
}
