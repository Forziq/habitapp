import { Award, ChartCandlestick, GraduationCap, Inbox, ListChecks, Moon, Repeat, Wallet, type LucideIcon } from "lucide-react";

export type PlaceName = "sort" | "habits" | "tasks" | "classes" | "grades" | "sleep" | "trading" | "money";

/** The places inside Track, in the order the sidebar and the Track page list them. */
export const TRACK_PLACES: { name: PlaceName; href: string; label: string; root: string; Icon: LucideIcon }[] = [
  { name: "sort", href: "/inbox", label: "To sort", root: "/inbox", Icon: Inbox },
  { name: "habits", href: "/habits", label: "Habits", root: "/habits", Icon: Repeat },
  { name: "tasks", href: "/tasks/today", label: "Tasks", root: "/tasks", Icon: ListChecks },
  { name: "classes", href: "/classes", label: "Classes", root: "/classes", Icon: GraduationCap },
  { name: "grades", href: "/track/grades", label: "Grades", root: "/track/grades", Icon: Award },
  { name: "sleep", href: "/track/sleep", label: "Sleep", root: "/track/sleep", Icon: Moon },
  { name: "trading", href: "/track/trading", label: "Trading", root: "/track/trading", Icon: ChartCandlestick },
  { name: "money", href: "/track/money", label: "Money", root: "/track/money", Icon: Wallet },
];

/** Which space a page belongs to. On the phone Settings hangs under Track. */
export function spaceOf(pathname: string): "today" | "track" {
  return pathname === "/" || pathname.startsWith("/wind-down") ? "today" : "track";
}
