"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";

/** Grouped inset list: solid rounded surface, rows divided by hairlines. */
export function ListGroup({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <ul aria-label={label} className="overflow-hidden rounded-[20px] bg-surface">
      {children}
    </ul>
  );
}

export type SwipeAction = {
  label: string;
  icon: ReactNode;
  tone: "accent" | "danger" | "neutral";
  onAction: () => void;
};

type RowProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
  /** Navigates; shows a chevron. */
  href?: string;
  /** Makes the whole row a button. */
  onClick?: () => void;
  /**
   * Swipes are sugar only: every action must also be reachable without a gesture,
   * so the caller offers it in the row's sheet or menu as well.
   */
  swipeActions?: { leading?: SwipeAction[]; trailing?: SwipeAction[] };
};

const TONES = {
  accent: "bg-accent-fill text-white",
  danger: "bg-danger text-white",
  neutral: "bg-label-2 text-white",
};
const ACTION_WIDTH = 80;
const FULL_SWIPE = 0.6;
const DIRECTION_LOCK = 8;

export function ListRow({ title, subtitle, leading, trailing, href, onClick, swipeActions }: RowProps) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const gesture = useRef<{ x: number; y: number; width: number; locked: boolean } | null>(null);
  const swiped = useRef(false);
  const leadingActions = swipeActions?.leading ?? [];
  const trailingActions = swipeActions?.trailing ?? [];
  const maxLeft = leadingActions.length * ACTION_WIDTH;
  const maxRight = trailingActions.length * ACTION_WIDTH;

  const content = (
    <>
      {leading && <span className="shrink-0">{leading}</span>}
      <span className="min-w-0 flex-1 text-left">
        <span className="text-body block truncate">{title}</span>
        {subtitle && <span className="text-subhead block text-label-2">{subtitle}</span>}
      </span>
      {trailing}
      {href && <ChevronRight aria-hidden strokeWidth={1.75} className="size-5 shrink-0 text-label-3" />}
    </>
  );
  const rowClass = "flex min-h-[52px] w-full items-center gap-3 bg-surface px-4 py-2";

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
  const inner = href ? (
    <Link href={href} className={rowClass}>{content}</Link>
  ) : onClick ? (
    <button type="button" onClick={onClick} className={rowClass}>{content}</button>
  ) : (
    <div className={rowClass}>{content}</div>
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
      className={`flex flex-col items-center justify-center gap-1 text-caption font-medium ${TONES[action.tone]}`}
    >
      {action.icon}
      {action.label}
    </button>
  );

  return (
    <li className="relative overflow-hidden border-t border-separator first:border-t-0">
      {swipeable && (
        <>
          {leadingActions.length > 0 && (
            <div aria-hidden={offset <= 0} className="absolute inset-y-0 left-0 flex">
              {leadingActions.map(actionButton)}
            </div>
          )}
          {trailingActions.length > 0 && (
            <div aria-hidden={offset >= 0} className="absolute inset-y-0 right-0 flex flex-row-reverse">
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
        className={`relative ${dragging ? "" : "transition-transform duration-300 ease-[var(--ease-spring)] motion-reduce:transition-none"}`}
      >
        {inner}
      </div>
    </li>
  );
}
