"use client";

import { ChevronRight, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { EASE, duration, motionLevel } from "@/lib/motion";

/** Rows that changed place glide to the new one, e.g. to close up after one was ticked off. A row that was dragged is there already. */
function useClosingUp(list: RefObject<HTMLUListElement | null>) {
  const places = useRef(new Map<Element, number>());
  useLayoutEffect(() => {
    const group = list.current;
    if (!group) return;
    const still = motionLevel() === "reduced" || "dropped" in group.dataset;
    group.removeAttribute("data-dropped");
    const next = new Map<Element, number>();
    for (const row of group.children as HTMLCollectionOf<HTMLElement>) {
      const top = row.offsetTop;
      const from = places.current.get(row);
      next.set(row, top);
      if (still || from === undefined || from === top) continue;
      row.animate([{ transform: `translateY(${from - top}px)` }, { transform: "none" }], { duration: duration("glide"), easing: EASE.calm });
    }
    places.current = next;
  });
}

/** A list on one glass panel, rows divided by lines. Inside a sheet or another panel it lies flat. */
export function ListGroup({ children, label, className = "", ref }: { children: ReactNode; label?: string; className?: string; ref?: RefObject<HTMLUListElement | null> }) {
  const own = useRef<HTMLUListElement>(null);
  const list = ref ?? own;
  useClosingUp(list);
  return (
    <ul ref={list} aria-label={label} className={`glass relative overflow-hidden rounded-panel py-1 ${className}`}>
      {children}
    </ul>
  );
}

export type SwipeAction = {
  label: string;
  icon: LucideIcon;
  tone: "done" | "danger" | "accent";
  onAction: () => void;
};

type RowProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
  /** Table-like columns inside the pressable area, before and after the title. */
  before?: ReactNode;
  after?: ReactNode;
  /** A line under the whole row, e.g. a mark that needs the width. */
  footer?: ReactNode;
  /** Navigates; shows a chevron. */
  href?: string;
  /** Loads the page behind href in full ahead of the tap, so it opens at once. */
  prefetch?: true;
  /** Makes the whole row a button. */
  onClick?: () => void;
  /**
   * Swipes are sugar only: every action must also be reachable without a gesture,
   * so the caller offers it in the row's sheet or menu as well.
   */
  swipeActions?: { leading?: SwipeAction[]; trailing?: SwipeAction[] };
  /** Render a div instead of an li, for rows wrapped by a sortable item that supplies the li. */
  as?: "li" | "div";
  /** Show the chevron on a button that opens something. */
  disclosure?: boolean;
  /** Hide the chevron on a row that has a href but also trailing controls. */
  chevron?: boolean;
  /** Tints the row, e.g. the task open in the side panel. */
  selected?: boolean;
  /** The page's main list: a little taller. */
  tall?: boolean;
  className?: string;
};

const TONES = {
  done: "bg-ok text-on-ok",
  accent: "bg-accent-soft text-ink",
  danger: "bg-danger-soft text-danger",
};
const ACTION_WIDTH = 78;
const FULL_SWIPE = 0.6;
const DIRECTION_LOCK = 8;

export function ListRow({ title, subtitle, leading, trailing, before, after, footer, href, prefetch, onClick, swipeActions, as = "li", disclosure = false, chevron = true, selected, tall, className = "" }: RowProps) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const gesture = useRef<{ x: number; y: number; width: number; locked: boolean } | null>(null);
  const swiped = useRef(false);
  const leadingActions = swipeActions?.leading ?? [];
  const trailingActions = swipeActions?.trailing ?? [];
  const maxLeft = leadingActions.length * ACTION_WIDTH;
  const maxRight = trailingActions.length * ACTION_WIDTH;

  const mainClass = `flex min-w-0 flex-1 items-center gap-3 py-2.5 text-left -outline-offset-2 ${tall ? "min-h-18" : "min-h-16"}`;
  const main = (
    <>
      {before}
      <span className="min-w-0 flex-1">
        <span className="block font-medium wrap-anywhere">{title}</span>
        {subtitle && <span className="text-small mt-0.5 block text-ink-2">{subtitle}</span>}
      </span>
      {after}
      {(disclosure || (href && chevron)) && <ChevronRight aria-hidden strokeWidth={1.8} className="size-[18px] shrink-0 text-ink-3" />}
    </>
  );

  function release() {
    const state = gesture.current;
    gesture.current = null;
    setDragging(false);
    if (!state) return;
    const full = state.width * FULL_SWIPE;
    if (offset > full && leadingActions[0]) leadingActions[0].onAction();
    else if (offset < -full && trailingActions[0]) trailingActions[0].onAction();
    else if (offset > ACTION_WIDTH / 2 && maxLeft) {
      setOffset(maxLeft);
      return;
    } else if (offset < -ACTION_WIDTH / 2 && maxRight) {
      setOffset(-maxRight);
      return;
    }
    setOffset(0);
  }

  const swipeable = leadingActions.length + trailingActions.length > 0;
  const body = href ? (
    <Link href={href} prefetch={prefetch} className={mainClass}>{main}</Link>
  ) : onClick ? (
    <button type="button" onClick={onClick} className={mainClass}>{main}</button>
  ) : (
    <div className={mainClass}>{main}</div>
  );
  const inner = (
    <>
      <div className={`flex items-center gap-3 px-(--row-x) transition-colors duration-fast ${selected ? "bg-accent-soft" : href || onClick ? "hover:bg-row" : ""}`}>
        {leading && <span className="shrink-0">{leading}</span>}
        {body}
        {trailing && <span className="flex shrink-0 items-center gap-1.5">{trailing}</span>}
      </div>
      {footer && <div className="px-(--row-x) pb-3">{footer}</div>}
    </>
  );

  const actionButton = (action: SwipeAction) => (
    <button
      key={action.label}
      type="button"
      onClick={() => {
        action.onAction();
        setOffset(0);
      }}
      style={{ width: ACTION_WIDTH }}
      className={`flex flex-col items-center justify-center gap-1 text-xs font-medium -outline-offset-2 ${TONES[action.tone]}`}
    >
      <action.icon aria-hidden strokeWidth={1.8} className="size-5" />
      {action.label}
    </button>
  );

  const Root = as;
  return (
    <Root
      className={`relative overflow-hidden ${as === "li" ? "border-t border-line first:border-t-0" : ""} ${className}`}
    >
      {swipeable && (
        <>
          {leadingActions.length > 0 && (
            <div className={`absolute inset-y-0 left-0 flex ${offset <= 0 ? "invisible" : ""}`}>
              {leadingActions.map(actionButton)}
            </div>
          )}
          {trailingActions.length > 0 && (
            <div className={`absolute inset-y-0 right-0 flex flex-row-reverse ${offset >= 0 ? "invisible" : ""}`}>
              {trailingActions.map(actionButton)}
            </div>
          )}
        </>
      )}
      <div
        onPointerDown={
          swipeable
            ? (e) => {
                if (e.pointerType === "mouse") return;
                swiped.current = false;
                gesture.current = { x: e.clientX - offset, y: e.clientY, width: e.currentTarget.offsetWidth, locked: false };
              }
            : undefined
        }
        onPointerMove={
          swipeable
            ? (e) => {
                const state = gesture.current;
                if (!state) return;
                const dx = e.clientX - state.x;
                if (!state.locked) {
                  if (Math.abs(e.clientY - state.y) > DIRECTION_LOCK && Math.abs(dx) < DIRECTION_LOCK * 2) {
                    gesture.current = null;
                    return;
                  }
                  if (Math.abs(dx - offset) < DIRECTION_LOCK) return;
                  state.locked = true;
                  swiped.current = true;
                  setDragging(true);
                  e.currentTarget.setPointerCapture(e.pointerId);
                }
                setOffset(Math.max(maxRight ? -state.width : 0, Math.min(maxLeft ? state.width : 0, dx)));
              }
            : undefined
        }
        onPointerUp={swipeable ? release : undefined}
        onPointerCancel={swipeable ? release : undefined}
        onClickCapture={(e) => {
          if (swiped.current) {
            e.preventDefault();
            e.stopPropagation();
            swiped.current = false;
          }
        }}
        style={{ transform: offset ? `translateX(${offset}px)` : undefined, touchAction: swipeable ? "pan-y" : undefined }}
        className={`relative ${dragging ? "" : "transition-transform duration-base ease-standard"}`}
      >
        {inner}
      </div>
    </Root>
  );
}
