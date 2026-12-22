import { ChartCandlestick, GraduationCap, Inbox, ListChecks, Moon, Repeat, type LucideIcon } from "lucide-react";

export type PlaceName = "sort" | "habits" | "tasks" | "classes" | "sleep" | "trading";

/** The places inside Track, in the order the sidebar and the Track page list them. */
export const TRACK_PLACES: { name: PlaceName; href: string; label: string; root: string; Icon: LucideIcon }[] = [
  { name: "sort", href: "/inbox", label: "To sort", root: "/inbox", Icon: Inbox },
  { name: "habits", href: "/habits", label: "Habits", root: "/habits", Icon: Repeat },
  { name: "tasks", href: "/tasks/today", label: "Tasks", root: "/tasks", Icon: ListChecks },
  { name: "classes", href: "/classes", label: "Classes", root: "/classes", Icon: GraduationCap },
  { name: "sleep", href: "/track/sleep", label: "Sleep", root: "/track/sleep", Icon: Moon },
  { name: "trading", href: "/track/trading", label: "Trading", root: "/track/trading", Icon: ChartCandlestick },
];

/** Which space a page belongs to. On the phone Settings hangs under Track. */
export function spaceOf(pathname: string): "today" | "track" {
  return pathname === "/" || pathname.startsWith("/wind-down") ? "today" : "track";
}
