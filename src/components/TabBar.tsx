"use client";

import { LayoutGrid, Plus, Sun } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCapture } from "./Capture";
import { isCockpit } from "./cockpit/AppShell";
import { CockpitTabBar } from "./cockpit/CockpitBars";

/** Everything that isn't Today lives under Track for now; Brain and Grow join when they have content. */
const TRACKED = ["/track", "/habits", "/tasks", "/classes", "/inbox", "/settings"];

const TABS = [
  { href: "/", label: "Today", match: (p: string) => p.startsWith("/wind-down"), Icon: Sun },
  { href: "/track", label: "Track", match: (p: string) => TRACKED.some((path) => p.startsWith(path)), Icon: LayoutGrid },
];

/** Bottom tab bar on phones: Today and Track, with the Capture button raised between them. The cockpit has its own. */
export function TabBar() {
  const pathname = usePathname()!;
  return isCockpit(pathname) ? <CockpitTabBar /> : <PlainTabBar pathname={pathname} />;
}

function PlainTabBar({ pathname }: { pathname: string }) {
  const capture = useCapture();
  const [today, track] = TABS.map(({ href, label, match, Icon }) => (
    <Link
      key={href}
      href={href}
      // Full prefetch keeps each tab in the client cache, so switching is instant.
      prefetch
      aria-current={match(pathname) ? "page" : undefined}
      className={`flex min-h-13 min-w-11 flex-1 basis-0 flex-col items-center justify-center gap-[3px] rounded-control text-[0.6875rem] font-semibold leading-tight transition-colors duration-fast [-webkit-touch-callout:none] ${
        match(pathname) ? "text-accent-text" : "text-ink-3"
      }`}
    >
      <Icon aria-hidden strokeWidth={1.75} className="size-5 shrink-0" />
      {label}
    </Link>
  ));

  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 select-none border-t border-line bg-surface px-2 pb-[max(8px,calc(env(safe-area-inset-bottom)-8px))] pt-1.5 desk:hidden"
    >
      <div className="mx-auto flex max-w-lg items-center">
        {today}
        <div className="flex flex-1 basis-0 justify-center">
          <button
            type="button"
            onClick={capture}
            aria-label="Capture"
            className="-mt-6 flex size-14 items-center justify-center rounded-full bg-accent text-on-accent shadow-lg ring-4 ring-surface transition-transform duration-fast active:scale-95"
          >
            <Plus aria-hidden strokeWidth={2} className="size-7" />
          </button>
        </div>
        {track}
      </div>
    </nav>
  );
}
