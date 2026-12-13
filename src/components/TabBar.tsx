"use client";

import { Activity, CircleCheck, ListChecks, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { GlassSurface } from "./GlassSurface";

const TABS = [
  { href: "/", label: "Today", match: (p: string) => p === "/", Icon: CircleCheck },
  { href: "/habits", label: "Habits", match: (p: string) => p.startsWith("/habits"), Icon: Activity },
  { href: "/tasks/inbox", label: "Tasks", match: (p: string) => p.startsWith("/tasks"), Icon: ListChecks },
  { href: "/settings", label: "Settings", match: (p: string) => p.startsWith("/settings"), Icon: Settings },
];

/** How far a press travels before it becomes a drag. */
const DRAG_THRESHOLD = 6;
/** Gap between tabs, as in the bar's `gap-1`. */
const GAP = 4;

const isDesktop = () => window.matchMedia("(min-width: 900px)").matches;
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

type Press = { id: number; startX: number; dragging: boolean; tapIndex: number | null };

/**
 * Floating glass pill on phones; a solid sidebar from 900 px.
 * On phones a lens marks the selected tab. It springs to a tapped tab, and
 * pressing the bar lifts it under the finger: drag along the bar and let go
 * on a tab to switch to it.
 */
export function TabBar() {
  const pathname = usePathname();
  const router = useRouter();
  const routeIndex = Math.max(0, TABS.findIndex((tab) => tab.match(pathname)));
  // The lens moves as soon as a tab is chosen; the route catches up when the page arrives.
  const [chosen, setChosen] = useState<{ index: number; from: string } | null>(null);
  const selected = chosen && chosen.from === pathname ? chosen.index : routeIndex;
  const [lifted, setLifted] = useState(false);
  const [underLens, setUnderLens] = useState<number | null>(null);

  const navRef = useRef<HTMLElement>(null);
  const lensRef = useRef<HTMLDivElement>(null);
  const press = useRef<Press | null>(null);
  /** When a drag last ended: the click some browsers send after it must not also navigate. */
  const dragEndedAt = useRef(-Infinity);
  const stretchRef = useRef<HTMLDivElement>(null);
  const lastPlaced = useRef<number | null>(null);

  /** Lens geometry in px, measured so it follows any bar width. */
  function measure() {
    const nav = navRef.current!;
    const lens = lensRef.current!;
    const step = lens.offsetWidth + GAP;
    return { nav, lens, step, max: step * (TABS.length - 1) };
  }

  /** Lens offset that centres it under the pointer, kept inside the bar. */
  function offsetAt(clientX: number) {
    const { nav, lens, max } = measure();
    const x = clientX - nav.getBoundingClientRect().left - nav.clientLeft - lens.offsetLeft - lens.offsetWidth / 2;
    return Math.min(max, Math.max(0, x));
  }

  function nearestTab(offset: number) {
    return Math.round(offset / measure().step);
  }

  function setLensOffset(offset: number) {
    lensRef.current!.style.transform = `translateX(${offset}px)`;
  }

  /** Stretches the lens along its path when it travels to another tab, further for longer trips. */
  function stretchTo(index: number) {
    const from = lastPlaced.current;
    lastPlaced.current = index;
    if (from === null || from === index || reducedMotion()) return;
    const pull = Math.min(1.12 + 0.08 * Math.abs(index - from), 1.36);
    stretchRef.current?.animate(
      [{ transform: "scale(1, 1)" }, { transform: `scale(${pull}, 0.88)`, offset: 0.35 }, { transform: "scale(1, 1)" }],
      { duration: 480, easing: "ease-out" },
    );
  }

  /** Rests the lens on a tab. */
  function placeOnTab(index: number) {
    const lens = lensRef.current;
    if (!lens) return;
    lens.style.transform = `translateX(calc(${index} * (100% + ${GAP}px)))`;
    stretchTo(index);
  }

  useLayoutEffect(() => {
    if (press.current) return;
    placeOnTab(selected);
    // Runs when the selection changes; the helpers only touch refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  function onPointerDown(e: PointerEvent<HTMLElement>) {
    if (!e.isPrimary || e.button !== 0 || isDesktop()) return;
    const link = (e.target as Element).closest("a");
    const tapIndex = link ? TABS.findIndex((tab) => tab.href === link.getAttribute("href")) : null;
    press.current = { id: e.pointerId, startX: e.clientX, dragging: false, tapIndex };
    const offset = offsetAt(e.clientX);
    setLensOffset(offset);
    stretchTo(nearestTab(offset));
    setLifted(true);
    setUnderLens(nearestTab(offset));
  }

  function onPointerMove(e: PointerEvent<HTMLElement>) {
    const current = press.current;
    if (!current || current.id !== e.pointerId) return;
    if (!current.dragging) {
      if (Math.abs(e.clientX - current.startX) < DRAG_THRESHOLD) return;
      current.dragging = true;
      // Captured from here on, so the press no longer ends in a click on the first link.
      lensRef.current!.dataset.dragging = "";
      try {
        navRef.current!.setPointerCapture(e.pointerId);
      } catch {
        // The pointer already went away; pointerup or pointercancel ends the press.
      }
    }
    const offset = offsetAt(e.clientX);
    setLensOffset(offset);
    setUnderLens(nearestTab(offset));
  }

  function endPress(e: PointerEvent<HTMLElement>, cancelled: boolean) {
    const current = press.current;
    if (!current || current.id !== e.pointerId) return;
    press.current = null;
    delete lensRef.current!.dataset.dragging;
    setLifted(false);
    setUnderLens(null);

    if (!current.dragging || cancelled) {
      // A tap: the link's own click navigates. Off a link, the lens goes back.
      placeOnTab(cancelled || current.tapIndex === null ? selected : current.tapIndex);
      return;
    }
    dragEndedAt.current = performance.now();
    const index = nearestTab(offsetAt(e.clientX));
    placeOnTab(index);
    setChosen({ index, from: pathname });
    if (pathname !== TABS[index].href) router.push(TABS[index].href);
  }

  const highlighted = underLens ?? selected;

  return (
    <GlassSurface
      as="nav"
      ref={navRef}
      aria-label="Main"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e: PointerEvent<HTMLElement>) => endPress(e, false)}
      onPointerCancel={(e: PointerEvent<HTMLElement>) => endPress(e, true)}
      onClickCapture={(e: MouseEvent) => {
        if (performance.now() - dragEndedAt.current > 400) return;
        dragEndedAt.current = -Infinity;
        e.preventDefault();
        e.stopPropagation();
      }}
      className="fixed inset-x-4 bottom-[calc(8px+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md touch-none select-none gap-1 rounded-full p-1 desk:glass-off desk:inset-y-0 desk:left-0 desk:right-auto desk:mx-0 desk:w-56 desk:max-w-none desk:touch-auto desk:flex-col desk:border-0 desk:border-r desk:border-separator desk:p-3 desk:pt-[calc(0.75rem+env(safe-area-inset-top))]"
    >
      <div ref={lensRef} aria-hidden className="tab-lens desk:hidden" data-lifted={lifted ? "" : undefined}>
        <div ref={stretchRef} className="h-full">
          <div className="tab-lens-body" />
        </div>
      </div>
      <p className="text-title-2 mb-3 mt-2 hidden px-3 desk:block">Habit</p>
      {TABS.map(({ href, label, match, Icon }, index) => {
        const active = match(pathname);
        return (
          <Link
            key={href}
            href={href}
            // Full prefetch keeps each tab in the client cache, so switching is instant.
            prefetch
            draggable={false}
            onClick={() => setChosen({ index, from: pathname })}
            aria-current={active ? "page" : undefined}
            data-under-lens={lifted && underLens === index ? "" : undefined}
            className={`tab-item relative flex min-h-[52px] min-w-11 flex-1 flex-col items-center justify-center rounded-full text-caption font-medium [-webkit-touch-callout:none] desk:min-h-11 desk:flex-none desk:items-stretch desk:rounded-xl desk:px-3 desk:text-body ${
              highlighted === index ? "text-accent-text" : "text-label-2"
            } ${active ? "desk:bg-fill desk:text-accent-text" : "desk:text-label-2"}`}
          >
            <span className="tab-item-content flex flex-col items-center gap-0.5 desk:flex-row desk:gap-3">
              <Icon aria-hidden strokeWidth={1.75} className="size-[22px] shrink-0" />
              {label}
            </span>
          </Link>
        );
      })}
    </GlassSurface>
  );
}
