import { BookMarked, CalendarClock, CreditCard, FileUp, LayoutTemplate, Link2, List, Settings, Split, type LucideIcon } from "lucide-react";
import { journalPath, type TradingSide } from "@/lib/trading";
import { BrainIcon, TodayIcon, TrackIcon } from "./icons";
import { BRAIN_PLACES, GROW_PLACES, MEDIA_PLACES, placeHref, SETTINGS_PLACES, TRACK_PLACES } from "./places";

export type AppPage = {
  href: string;
  label: string;
  /** The page it's inside. */
  within?: string;
  Icon: LucideIcon;
  /** Other words it's looked for by. */
  also?: string;
};

/** Pages a tab opens by itself: never worth a shortcut. */
const TABS = ["/", "/track", "/brain", "/grow"];

const ALSO: Record<string, string> = {
  "/inbox": "inbox captures notes",
  "/tasks/today": "to do todo",
  "/classes": "timetable college lectures",
  "/track/grades": "marks exams results",
  "/track/sleep": "wake up alarm",
  "/track/body": "health steps workouts weight",
  "/track/trading": "futures forex journal trades",
  "/track/money": "spending income budget expenses profit",
  "/track/parcels": "orders deliveries packages shipments shipping tracking post",
  "/brain/people": "friends birthdays contacts",
  "/brain/media": "backlog collections themes",
  "/brain/media?kind=watch": "films movies shows tv series",
  "/brain/media?kind=book": "reading",
  "/brain/media?kind=perfume": "fragrances scents cologne cabinet",
  "/grow/reviews": "weekly monthly quarterly",
  "/grow/wrapped": "year",
  "/settings/appearance": "theme dark accent colour",
  "/settings/data": "export backup",
  "/settings/integrations": "tokens shortcuts widget claude",
  "/settings/sign-in": "password passkey",
};

const inside = (within: string, places: { href: string; label: string; Icon: LucideIcon }[]): AppPage[] =>
  places.map(({ href, label, Icon }) => ({ href, label, within, Icon, also: ALSO[href] }));

/** Every page that can be opened by its name. Records (one habit, one trade) are found by what they're called. */
export const PAGES: AppPage[] = [
  { href: "/", label: "Today", Icon: TodayIcon, also: "home cockpit" },
  { href: "/track", label: "Track", Icon: TrackIcon },
  ...inside("Track", TRACK_PLACES),
  { href: journalPath("solana"), label: "Solana", within: "Trading", Icon: Link2, also: "crypto wallet trades" },
  { href: `${journalPath("futures_forex")}/lists?show=setups`, label: "Playbook", within: "Trading", Icon: BookMarked, also: "setups strategies conditions" },
  { href: "/tasks/upcoming", label: "Upcoming", within: "Tasks", Icon: CalendarClock },
  { href: "/tasks/templates", label: "Templates", within: "Tasks", Icon: LayoutTemplate },
  { href: "/track/money/subscriptions", label: "Subscriptions", within: "Money", Icon: CreditCard, also: "renewals" },
  { href: "/track/money/splits", label: "Splits", within: "Money", Icon: Split, also: "divide payout percentages tax savings calculator" },
  { href: "/track/money/lists", label: "Money lists", within: "Money", Icon: List, also: "categories" },
  { href: "/track/money/import", label: "Import a statement", within: "Money", Icon: FileUp, also: "bank csv" },
  { href: "/brain", label: "Brain", Icon: BrainIcon },
  ...inside("Brain", BRAIN_PLACES),
  ...inside("Media", MEDIA_PLACES),
  ...inside("Grow", GROW_PLACES),
  ...inside("Settings", SETTINGS_PLACES.map((place) => (place.href === "/settings" ? { ...place, label: "Settings", Icon: Settings } : place))),
];

/** What holding a tab lists. Brain has each tab of Media instead of Media itself, which saves a page on the way. */
export function tabPages(space: "track" | "brain" | "grow", tradingSide: TradingSide): AppPage[] {
  if (space === "grow") return GROW_PLACES;
  if (space === "brain") return [...BRAIN_PLACES.filter(({ href }) => href !== "/brain/media"), ...MEDIA_PLACES];
  return [...TRACK_PLACES.map((place) => ({ ...place, href: placeHref(place, tradingSide) })), { href: "/settings", label: "Settings", Icon: Settings }];
}

const wordsOf = (text: string): string[] => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** One letter fits too much. */
const MIN_QUERY = 2;

/** Pages with every word of the query at the start of one of theirs. A page's own name comes before its other words. */
export function findPages(query: string, limit = 4): AppPage[] {
  const asked = wordsOf(query);
  if (asked.join("").length < MIN_QUERY) return [];
  const fits = (words: string[]) => asked.every((word) => words.some((one) => one.startsWith(word)));
  const named = PAGES.filter(({ label }) => fits(wordsOf(label)));
  const other = PAGES.filter((page) => !named.includes(page) && fits(wordsOf(`${page.label} ${page.within ?? ""} ${page.also ?? ""}`)));
  return [...named, ...other].slice(0, limit);
}

/** Films and shows had a page each before Watch. Links and visits from then still count for it. */
export const movedTo = (href: string): string => href.replace(/^(\/brain\/media\?kind=)(?:film|show)$/, "$1watch");

/** The page an address counts for, or null for a record and for what a tab opens. */
export function pageAt(pathname: string, kind: string | null): AppPage | null {
  // His own lists change; they all count for Tasks.
  const path = /^\/tasks\/(\d+|inbox)$/.test(pathname) ? "/tasks/today" : pathname;
  const href = movedTo(path === "/brain/media" && kind ? `${path}?kind=${kind}` : path);
  return TABS.includes(href) ? null : (PAGES.find((page) => page.href === href) ?? null);
}
