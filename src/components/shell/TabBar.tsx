"use client";

import { Plus, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useRef, useState, type PointerEvent } from "react";
import { useCapture } from "@/components/Capture";
import type { TradingSide } from "@/lib/trading";
import { BrainIcon, GrowIcon, TodayIcon, TrackIcon } from "./icons";
import { pageAt, tabPages, type AppPage } from "./pages";
import { isFullScreen, spaceOf } from "./places";
import { pressField } from "./press";
import { recentPages } from "./recent";
import { rowAt, TabMenu, type Space } from "./TabMenu";

const TABS: Record<Space, { href: string; label: string; Icon: LucideIcon }> = {
  today: { href: "/", label: "Today", Icon: TodayIcon },
  track: { href: "/track", label: "Track", Icon: TrackIcon },
  brain: { href: "/brain", label: "Brain", Icon: BrainIcon },
  grow: { href: "/grow", label: "Grow", Icon: GrowIcon },
};
const HOLD_MS = 350;
/** A finger that moves further than this isn't holding. */
const STILL_PX = 10;

/** Phone: the spaces, with Capture raised in the middle. Holding a space lists its pages; slide to one, or let go and tap it. */
export function TabBar({ tradingSide }: { tradingSide: TradingSide }) {
  const capture = useCapture();
  const pathname = usePathname()!;
  const kind = useSearchParams()?.get("kind") ?? null;
  const [menu, setMenu] = useState<{ space: Space; pages: AppPage[]; focus: boolean } | null>(null);
  const bar = useRef<HTMLElement>(null);
  const press = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout>; held: boolean; over: HTMLElement | null } | null>(null);
  /** A press on the page beside the menu puts it away. Lifting the finger that opened it doesn't. */
  const outside = useRef(false);

  const close = useCallback((back: boolean) => {
    setMenu(null);
    if (back) bar.current?.querySelector<HTMLElement>("[aria-expanded=true]")?.focus();
  }, []);

  function open(space: Space, focus: boolean) {
    outside.current = false;
    setMenu({ space, pages: space === "today" ? recentPages() : tabPages(space, tradingSide), focus });
  }

  /** The row under the finger is lit. */
  function light(row: HTMLElement | null) {
    if (!press.current || press.current.over === row) return;
    press.current.over?.removeAttribute("data-over");
    row?.setAttribute("data-over", "");
    press.current.over = row;
  }

  function onPointerDown(event: PointerEvent, space: Space) {
    if (!event.isPrimary || event.button !== 0) return;
    clearTimeout(press.current?.timer);
    // The tab hears about the pointer until it's lifted, also once it's over the menu.
    event.currentTarget.setPointerCapture(event.pointerId);
    const timer = setTimeout(() => {
      if (press.current) press.current.held = true;
      open(space, false);
    }, HOLD_MS);
    press.current = { x: event.clientX, y: event.clientY, timer, held: false, over: null };
  }

  function onPointerMove(event: PointerEvent) {
    const now = press.current;
    if (!now) return;
    if (now.held) light(rowAt(event.clientX, event.clientY));
    else if (Math.hypot(event.clientX - now.x, event.clientY - now.y) > STILL_PX) clearTimeout(now.timer);
  }

  function onPointerEnd(event: PointerEvent) {
    const now = press.current;
    if (!now) return;
    clearTimeout(now.timer);
    const row = now.over;
    light(null);
    if (now.held && event.type === "pointerup") row?.click();
  }

  if (isFullScreen(pathname)) return null;
  const here = spaceOf(pathname);

  const tab = (space: Space) => {
    const { href, label, Icon } = TABS[space];
    return (
      // Full prefetch keeps each tab in the client cache, so switching is instant.
      <Link
        href={href}
        prefetch
        draggable={false}
        aria-current={space === here ? "page" : undefined}
        aria-haspopup="menu"
        aria-expanded={menu?.space === space}
        onPointerDown={(event) => onPointerDown(event, space)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onContextMenu={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          if (event.key !== "ArrowUp") return;
          event.preventDefault();
          open(space, true);
        }}
        onClick={(event) => {
          // The click that ends a hold isn't a tap. One from the keyboard has no press before it.
          if (press.current?.held && event.detail > 0) return event.preventDefault();
          setMenu(null);
        }}
        className={`flex min-h-14 touch-none flex-col items-center justify-center gap-1 text-xs font-medium transition-colors duration-fast [-webkit-touch-callout:none] ${space === here || menu?.space === space ? "text-accent" : "text-ink-3"}`}
      >
        <Icon aria-hidden strokeWidth={1.8} className="size-5.5 shrink-0" />
        {label}
      </Link>
    );
  };

  return (
    <>
      {menu && (
        <div
          aria-hidden
          className="fixed inset-0 z-40 touch-none desk:hidden"
          onPointerDown={() => void (outside.current = true)}
          onClick={() => outside.current && close(false)}
        />
      )}
      <nav
        ref={bar}
        aria-label="Main"
        className="glass glass-bar fixed inset-x-0 bottom-0 z-40 select-none border-x-0! border-b-0! px-2 pb-[max(8px,calc(env(safe-area-inset-bottom)-12px))] pt-1.5 desk:hidden"
      >
        <div className="mx-auto grid max-w-lg grid-cols-[1fr_1fr_5rem_1fr_1fr]">
          {tab("today")}
          {tab("track")}
          <div className="flex justify-center">
            <button
              type="button"
              aria-label="Capture"
              onClick={() => {
                setMenu(null);
                pressField();
                capture();
              }}
              className="-mt-5.5 grid size-14 place-items-center rounded-full bg-accent text-on-accent shadow-[0_0_0_6px_var(--ground),0_0_0_7px_var(--outline),0_10px_24px_-8px_var(--accent)] transition-[scale] duration-fast active:scale-[0.97]"
            >
              <Plus aria-hidden strokeWidth={2.4} className="size-6" />
            </button>
          </div>
          {tab("brain")}
          {tab("grow")}
        </div>
      </nav>
      {menu && <TabMenu key={menu.space} {...menu} label={menu.space === "today" ? "Recent pages and search" : TABS[menu.space].label} current={pageAt(pathname, kind)?.href ?? pathname} onClose={close} />}
    </>
  );
}
