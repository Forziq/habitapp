"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useOptimistic, type MouseEvent } from "react";
import { journalPath, SIDE_LABELS, TRADING_SIDES, type TradingSide } from "@/lib/trading";
import { updateSettings } from "@/server/actions/settings";

/** Between the two halves of the journal, each a page of its own. Trading opens on the one that was open last. */
export function SideSwitch({ side, className = "" }: { side: TradingSide; className?: string }) {
  const router = useRouter();
  const [shown, show] = useOptimistic(side);

  function open(event: MouseEvent, next: TradingSide) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    if (next === shown) return;
    startTransition(async () => {
      show(next);
      // Remembered before the page opens, so the link in the sidebar follows. Offline it still opens.
      await updateSettings({ tradingSide: next }).catch(() => {});
      startTransition(() => router.push(journalPath(next)));
    });
  }

  return (
    <nav aria-label="Journal" className={`row flex min-h-12 min-w-0 rounded-button p-[3px] ${className}`}>
      {TRADING_SIDES.map((value) => (
        <Link
          key={value}
          href={journalPath(value)}
          aria-current={value === shown ? "page" : undefined}
          onClick={(event) => open(event, value)}
          className={`flex min-h-11 min-w-0 flex-1 items-center justify-center rounded-[11px] border px-1.5 text-center text-sm font-medium transition-colors duration-fast ${value === shown ? "border-accent bg-accent-soft text-ink" : "border-transparent text-ink-2 hover:text-ink"}`}
        >
          {SIDE_LABELS[value]}
        </Link>
      ))}
    </nav>
  );
}
