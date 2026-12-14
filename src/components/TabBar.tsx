"use client";

import { GraduationCap, ListChecks, SlidersHorizontal, Sun } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { HabitsIcon } from "./icons";

const TABS = [
  { href: "/", label: "Today", match: (p: string) => p === "/", Icon: Sun },
  { href: "/habits", label: "Habits", match: (p: string) => p.startsWith("/habits"), Icon: HabitsIcon },
  { href: "/classes", label: "Classes", match: (p: string) => p.startsWith("/classes"), Icon: GraduationCap },
  { href: "/tasks/inbox", label: "Tasks", match: (p: string) => p.startsWith("/tasks"), Icon: ListChecks },
  { href: "/settings", label: "Settings", match: (p: string) => p.startsWith("/settings"), Icon: SlidersHorizontal },
];

/** How far a press travels before it becomes a drag. */
const DRAG_THRESHOLD = 6;

type Press = { id: number; startX: number; dragging: boolean };

/**
 * Bottom tab bar on phones. A marker on the top line slides to the chosen tab; press and
 * drag along the bar to carry it, and let go on a tab to switch to it.
 */
export function TabBar() {
  const pathname = usePathname()!;
  const router = useRouter();
  const routeIndex = Math.max(0, TABS.findIndex((tab) => tab.match(pathname)));
  // The marker moves as soon as a tab is chosen; the route catches up when the page arrives.
  const [chosen, setChosen] = useState<{ index: number; from: string } | null>(null);
  const selected = chosen && chosen.from === pathname ? chosen.index : routeIndex;
  const [underFinger, setUnderFinger] = useState<number | null>(null);
  const highlighted = underFinger ?? selected;

  const navRef = useRef<HTMLElement>(null);
  const markerRef = useRef<HTMLDivElement>(null);
  const press = useRef<Press | null>(null);
  /** When a drag last ended: the click some browsers send after it must not also navigate. */
  const dragEndedAt = useRef(-Infinity);

  function placeOnTab(index: number) {
    if (markerRef.current) markerRef.current.style.transform = `translateX(${index * 100}%)`;
  }

  useLayoutEffect(() => {
    if (!press.current) placeOnTab(selected);
  }, [selected]);

  /** The marker's offset that centres it under the pointer, kept inside the bar, and the tab it is on. */
  function positionAt(clientX: number) {
    const marker = markerRef.current!;
    const width = marker.offsetWidth;
    const x = clientX - navRef.current!.getBoundingClientRect().left - marker.offsetLeft - width / 2;
    const offset = Math.min(width * (TABS.length - 1), Math.max(0, x));
    return { offset, index: Math.round(offset / width) };
  }

  function onPointerMove(e: PointerEvent<HTMLElement>) {
    const current = press.current;
    if (!current || current.id !== e.pointerId) return;
    if (!current.dragging) {
      if (Math.abs(e.clientX - current.startX) < DRAG_THRESHOLD) return;
      current.dragging = true;
      // Captured from here on, so the press no longer ends in a click on the first link.
      markerRef.current!.dataset.dragging = "";
      try {
        navRef.current!.setPointerCapture(e.pointerId);
      } catch {
        // The pointer already went away; pointerup or pointercancel ends the press.
      }
    }
    const { offset, index } = positionAt(e.clientX);
    markerRef.current!.style.transform = `translateX(${offset}px)`;
    setUnderFinger(index);
  }

  function endPress(e: PointerEvent<HTMLElement>, cancelled: boolean) {
    const current = press.current;
    if (!current || current.id !== e.pointerId) return;
    press.current = null;
    delete markerRef.current!.dataset.dragging;
    setUnderFinger(null);
    if (!current.dragging) return; // A tap: the link's own click navigates.
    dragEndedAt.current = performance.now();
    if (cancelled) {
      placeOnTab(selected);
      return;
    }
    const { index } = positionAt(e.clientX);
    placeOnTab(index);
    setChosen({ index, from: pathname });
    if (pathname !== TABS[index].href) router.push(TABS[index].href);
  }

  return (
    <nav
      ref={navRef}
      aria-label="Main"
      onPointerDown={(e) => {
        if (e.isPrimary && e.button === 0) press.current = { id: e.pointerId, startX: e.clientX, dragging: false };
      }}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => endPress(e, false)}
      onPointerCancel={(e) => endPress(e, true)}
      onClickCapture={(e: MouseEvent) => {
        if (performance.now() - dragEndedAt.current > 400) return;
        dragEndedAt.current = -Infinity;
        e.preventDefault();
        e.stopPropagation();
      }}
      className="fixed inset-x-0 bottom-0 z-40 touch-none select-none border-t border-line bg-surface px-2 pb-[max(8px,calc(env(safe-area-inset-bottom)-8px))] pt-1.5 desk:hidden"
    >
      <div className="relative mx-auto flex max-w-lg">
        <div
          ref={markerRef}
          aria-hidden
          className="tab-marker absolute -top-[7px] left-0 flex w-1/5 justify-center transition-transform duration-base ease-standard data-dragging:transition-none"
        >
          <span className="h-0.5 w-14 rounded-[2px] bg-accent" />
        </div>
        {TABS.map(({ href, label, match, Icon }, index) => (
          <Link
            key={href}
            href={href}
            // Full prefetch keeps each tab in the client cache, so switching is instant.
            prefetch
            draggable={false}
            onClick={() => setChosen({ index, from: pathname })}
            aria-current={match(pathname) ? "page" : undefined}
            className={`flex min-h-13 min-w-11 flex-1 basis-0 flex-col items-center justify-center gap-[3px] rounded-control text-[0.6875rem] font-semibold leading-tight transition-colors duration-fast [-webkit-touch-callout:none] ${
              highlighted === index ? "text-accent-text" : "text-ink-3"
            }`}
          >
            <Icon aria-hidden strokeWidth={1.75} className="size-5 shrink-0" />
            {label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
