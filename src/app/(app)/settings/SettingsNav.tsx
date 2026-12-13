"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const SECTIONS = [
  { href: "/settings", label: "General" },
  { href: "/settings/notifications", label: "Notifications" },
  { href: "/settings/calendar", label: "Calendar" },
  { href: "/settings/integrations", label: "Integrations" },
  { href: "/settings/activity", label: "Activity" },
  { href: "/settings/sign-in", label: "Sign-in" },
  { href: "/settings/data", label: "Data" },
];

/** Desktop: the second-level nav. Phones have one long page instead. */
export function SettingsNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Settings sections" className="flex w-50 shrink-0 flex-col gap-0.5 max-desk:hidden">
      <h1 className="mb-4 text-[1.75rem] font-semibold leading-9 tracking-[-0.025em]">Settings</h1>
      {SECTIONS.map(({ href, label }) => {
        const active = pathname === href;
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`text-control flex min-h-10 items-center rounded-control px-2.5 transition-colors duration-fast ${
              active ? "bg-accent-soft font-semibold text-accent-text" : "font-medium text-ink-2 hover:bg-raised"
            }`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
