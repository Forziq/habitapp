"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCapture } from "@/components/Capture";
import { BrainIcon, GrowIcon, TodayIcon, TrackIcon } from "./icons";
import { spaceOf } from "./places";
import { pressField } from "./press";

/** Phone: the spaces, with Capture raised in the middle. */
export function TabBar() {
  const capture = useCapture();
  const pathname = usePathname()!;
  const space = spaceOf(pathname);
  const tab = (current: boolean) =>
    `flex min-h-14 flex-col items-center justify-center gap-1 text-xs font-medium transition-colors duration-fast [-webkit-touch-callout:none] ${current ? "text-accent" : "text-ink-3"}`;
  // The wind-down has the whole screen: its own buttons stand where the tabs would.
  if (pathname === "/wind-down") return null;
  return (
    <nav
      aria-label="Main"
      className="glass glass-bar fixed inset-x-0 bottom-0 z-40 select-none border-x-0! border-b-0! px-2 pb-[max(8px,calc(env(safe-area-inset-bottom)-12px))] pt-1.5 desk:hidden"
    >
      <div className="mx-auto grid max-w-lg grid-cols-[1fr_1fr_5rem_1fr_1fr]">
        {/* Full prefetch keeps each tab in the client cache, so switching is instant. */}
        <Link href="/" prefetch aria-current={space === "today" ? "page" : undefined} className={tab(space === "today")}>
          <TodayIcon aria-hidden strokeWidth={1.8} className="size-5.5 shrink-0" />
          Today
        </Link>
        <Link href="/track" prefetch aria-current={space === "track" ? "page" : undefined} className={tab(space === "track")}>
          <TrackIcon aria-hidden strokeWidth={1.8} className="size-5.5 shrink-0" />
          Track
        </Link>
        <div className="flex justify-center">
          <button
            type="button"
            aria-label="Capture"
            onClick={() => {
              pressField();
              capture();
            }}
            className="-mt-5.5 grid size-14 place-items-center rounded-full bg-accent text-on-accent shadow-[0_0_0_6px_var(--ground),0_0_0_7px_var(--outline),0_10px_24px_-8px_var(--accent)] transition-[scale] duration-fast active:scale-[0.97]"
          >
            <Plus aria-hidden strokeWidth={2.4} className="size-6" />
          </button>
        </div>
        <Link href="/brain" prefetch aria-current={space === "brain" ? "page" : undefined} className={tab(space === "brain")}>
          <BrainIcon aria-hidden strokeWidth={1.8} className="size-5.5 shrink-0" />
          Brain
        </Link>
        <Link href="/grow" prefetch aria-current={space === "grow" ? "page" : undefined} className={tab(space === "grow")}>
          <GrowIcon aria-hidden strokeWidth={1.8} className="size-5.5 shrink-0" />
          Grow
        </Link>
      </div>
    </nav>
  );
}
