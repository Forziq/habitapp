"use client";

import { Activity, Bell, Calendar, ChartCandlestick, Database, KeyRound, Palette, Plug, SlidersHorizontal, Sparkles, Wallet, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const SECTIONS: { href: string; label: string; Icon: LucideIcon }[] = [
  { href: "/settings", label: "General", Icon: SlidersHorizontal },
  { href: "/settings/appearance", label: "Appearance", Icon: Palette },
  { href: "/settings/notifications", label: "Notifications", Icon: Bell },
  { href: "/settings/calendar", label: "Calendars", Icon: Calendar },
  { href: "/settings/ai", label: "AI", Icon: Sparkles },
  { href: "/settings/trading", label: "Trading", Icon: ChartCandlestick },
  { href: "/settings/solana", label: "Solana wallet", Icon: Wallet },
  { href: "/settings/integrations", label: "Integrations", Icon: Plug },
  { href: "/settings/activity", label: "Activity", Icon: Activity },
  { href: "/settings/sign-in", label: "Sign-in", Icon: KeyRound },
  { href: "/settings/data", label: "Data", Icon: Database },
];

/** Desktop: the groups beside the open one, so there is no going back and forth. */
export function SettingsNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Settings sections" className="flex w-52 shrink-0 flex-col gap-1 max-desk:hidden">
      {SECTIONS.map(({ href, label, Icon }) => {
        const active = pathname === href || (href !== "/settings" && pathname?.startsWith(`${href}/`));
        return (
          <Link
            key={href}
            href={href}
            prefetch
            aria-current={active ? "page" : undefined}
            className={`flex min-h-11 items-center gap-3 rounded-field px-3 text-sm font-medium transition-colors duration-fast ${active ? "bg-accent-soft text-ink" : "text-ink-2 hover:bg-row"}`}
          >
            <Icon aria-hidden strokeWidth={1.8} className="size-4.5" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
