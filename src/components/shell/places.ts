import { Award, Bookmark, CalendarCheck, ChartCandlestick, GraduationCap, HeartPulse, Hourglass, Inbox, Layers, Lightbulb, ListChecks, Moon, Orbit, Repeat, Sparkle, Target, UserRound, Wallet, type LucideIcon } from "lucide-react";
import { journalPath, type TradingSide } from "@/lib/trading";

export type PlaceName = "sort" | "habits" | "tasks" | "classes" | "grades" | "sleep" | "body" | "trading" | "money";

/** The places inside Track, in the order the sidebar and the Track page list them. */
export const TRACK_PLACES: { name: PlaceName; href: string; label: string; root: string; Icon: LucideIcon }[] = [
  { name: "sort", href: "/inbox", label: "To sort", root: "/inbox", Icon: Inbox },
  { name: "habits", href: "/habits", label: "Habits", root: "/habits", Icon: Repeat },
  { name: "tasks", href: "/tasks/today", label: "Tasks", root: "/tasks", Icon: ListChecks },
  { name: "classes", href: "/classes", label: "Classes", root: "/classes", Icon: GraduationCap },
  { name: "grades", href: "/track/grades", label: "Grades", root: "/track/grades", Icon: Award },
  { name: "sleep", href: "/track/sleep", label: "Sleep", root: "/track/sleep", Icon: Moon },
  { name: "body", href: "/track/body", label: "Body", root: "/track/body", Icon: HeartPulse },
  { name: "trading", href: "/track/trading", label: "Trading", root: "/track/trading", Icon: ChartCandlestick },
  { name: "money", href: "/track/money", label: "Money", root: "/track/money", Icon: Wallet },
];

/** The places inside Brain. A book has an address of its own. */
export const BRAIN_PLACES: { href: string; label: string; roots: string[]; Icon: LucideIcon }[] = [
  { href: "/brain/people", label: "People", roots: ["/brain/people"], Icon: UserRound },
  { href: "/brain/lessons", label: "Lessons", roots: ["/brain/lessons"], Icon: Lightbulb },
  { href: "/brain/ideas", label: "Ideas", roots: ["/brain/ideas"], Icon: Sparkle },
  { href: "/brain/memories", label: "Memories", roots: ["/brain/memories"], Icon: Bookmark },
  { href: "/brain/media", label: "Media", roots: ["/brain/media", "/brain/books", "/brain/perfumes"], Icon: Layers },
];

/** The places inside Grow. Goals are on its first page. */
export const GROW_PLACES: { href: string; label: string; Icon: LucideIcon }[] = [
  { href: "/grow", label: "Goals", Icon: Target },
  { href: "/grow/reviews", label: "Reviews", Icon: CalendarCheck },
  { href: "/grow/countdowns", label: "Countdowns", Icon: Hourglass },
  { href: "/grow/wrapped", label: "Wrapped", Icon: Orbit },
];

/** The place inside Grow a page belongs to. A goal's own page is under Goals. */
export const growPlace = (pathname: string): string => GROW_PLACES.findLast(({ href }) => pathname.startsWith(href))?.href ?? "/grow";

/** Every place from the top of the sidebar to its foot, which on the phone is from the left tab to the right one. */
const ORDER = ["/", "/wind-down", "/track", ...TRACK_PLACES.map(({ root }) => root), "/brain", ...BRAIN_PLACES.flatMap(({ roots }) => roots), ...GROW_PLACES.map(({ href }) => href), "/settings"];

/** Where a page is in that order, by the longest address it starts with. */
export function placeOrder(pathname: string): number {
  let found = 0;
  ORDER.forEach((root, i) => {
    if (root !== "/" && pathname.startsWith(root) && root.length > (found === 0 ? 0 : ORDER[found].length)) found = i;
  });
  return found;
}

/** Wrapped has the whole window, on desktop too: no sidebar either. */
export const isAlone = (pathname: string): boolean => pathname.startsWith("/grow/wrapped");

/** Pages with the whole screen to themselves: their own buttons stand where the tabs would. */
export function isFullScreen(pathname: string): boolean {
  return isAlone(pathname) || pathname === "/wind-down" || /^\/grow\/reviews\/.+\/go$/.test(pathname);
}

/** Where a place opens. Trading has two pages, and opens on the one that was open last. */
export function placeHref({ name, href }: { name: string; href: string }, tradingSide: TradingSide): string {
  return name === "trading" ? journalPath(tradingSide) : href;
}

/** Which space a page belongs to. On the phone Settings hangs under Track. */
export function spaceOf(pathname: string): "today" | "track" | "brain" | "grow" {
  if (pathname.startsWith("/brain")) return "brain";
  if (pathname.startsWith("/grow")) return "grow";
  return pathname === "/" || pathname.startsWith("/wind-down") ? "today" : "track";
}
