"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, type MouseEvent } from "react";
import { journalPath, SIDE_LABELS, type TradingSide } from "@/lib/trading";
import { updateSettings } from "@/server/actions/settings";

/** The way to the other half of the journal, with a small picture of its field. Trading opens on the one that was open last. */
export function SideDoor({ to }: { to: TradingSide }) {
  const router = useRouter();

  function open(event: MouseEvent) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    startTransition(async () => {
      // Remembered before the page opens, so the link in the sidebar follows. Offline it still opens.
      await updateSettings({ tradingSide: to }).catch(() => {});
      startTransition(() => router.push(journalPath(to)));
    });
  }

  return (
    <Link
      href={journalPath(to)}
      onClick={open}
      aria-label={`Go to ${SIDE_LABELS[to]}`}
      className="row flex h-11 shrink-0 items-center gap-2 rounded-button pl-1 pr-3 text-sm font-medium transition-[border-color,scale] duration-fast hover:border-accent active:scale-[0.97] group-data-compact:pr-1"
    >
      <Picture side={to} />
      <span className="group-data-compact:hidden">{SIDE_LABELS[to]}</span>
    </Link>
  );
}

function Picture({ side }: { side: TradingSide }) {
  const ink = "var(--ink)";
  return (
    <span
      aria-hidden
      data-door={side}
      className="h-8.5 w-10 shrink-0 overflow-hidden rounded-[10px]"
      style={{
        background:
          side === "solana"
            ? "linear-gradient(135deg, color-mix(in srgb, var(--door) 34%, var(--ground)), color-mix(in srgb, var(--door-2) 34%, var(--ground)))"
            : "linear-gradient(180deg, color-mix(in srgb, var(--door) 36%, var(--ground)), color-mix(in srgb, var(--door-2) 26%, var(--ground)))",
      }}
    >
      <svg viewBox="0 0 40 34" className="size-full">
        {side === "solana" ? (
          <>
            <path d="M7 24Q12 8 20 12T33 9M20 12Q24 22 31 25M7 24Q18 30 31 25" fill="none" stroke={ink} strokeOpacity={0.6} strokeWidth={1.2} />
            {[[7, 24, 2.8], [20, 12, 3.6], [33, 9, 2], [31, 25, 2.6]].map(([cx, cy, r]) => <circle key={cx} cx={cx} cy={cy} r={r} fill={ink} />)}
          </>
        ) : (
          <>
            <path d="M0 9H40M0 17H40" stroke={ink} strokeOpacity={0.5} strokeWidth={1.2} />
            <path d="M0 25.5H40" stroke={ink} strokeOpacity={0.7} strokeWidth={1.2} strokeDasharray="3 2.5" />
            <rect x={12} y={9} width={6} height={8} rx={1} fill={ink} />
            <rect x={23} y={17} width={6} height={8.5} rx={1} fill="none" stroke={ink} strokeWidth={1.3} />
          </>
        )}
      </svg>
    </span>
  );
}
