"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type CSSProperties, type ReactNode } from "react";

const GROUPS = {
  card: "",
  // Inside a card that already has the outline.
  inset: "desk:rounded-none desk:border-x-0 desk:border-b-0",
  dense: "desk:rounded-none desk:border-x-0 desk:border-b-0",
  // Rows straight on the page, between lines.
  flat: "desk:rounded-none desk:border-x-0 desk:bg-transparent",
};

export type GroupLook = keyof typeof GROUPS;

/** A list on a flat surface, rows divided by 1 px lines. `look` changes its desktop outline. */
export function ListGroup({ children, label, look = "card" }: { children: ReactNode; label?: string; look?: GroupLook }) {
  return (
    <ul aria-label={label} className={`overflow-hidden rounded-card border border-line bg-surface ${GROUPS[look]}`}>
      {children}
    </ul>
  );
}

export type SwipeAction = {
  label: string;
  tone: "accent" | "danger" | "neutral";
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
  /** Position in the list, so rows rise one after another on a first load. */
  index?: number;
  /** Tints the row, e.g. the task open in the side panel. */
  selected?: boolean;
  /** On desktop the row sits on the page, or keeps to the tighter height of a dense list. */
  look?: GroupLook;
  className?: string;
};

const TONES = {
  accent: "bg-accent text-on-accent",
  danger: "bg-danger text-on-danger",
  neutral: "bg-raised text-ink",
};
const ACTION_WIDTH = 88;
const ROW_LOOKS = {
  card: "px-3.5",
  inset: "px-3.5 desk:px-4",
  dense: "px-3.5 desk:px-4",
  flat: "px-3.5 desk:px-2",
};
const FULL_SWIPE = 0.6;
const ROW_HEIGHTS = { card: "", inset: "", dense: "desk:min-h-12 desk:py-1", flat: "desk:min-h-[46px] desk:py-0.5" };
const DIRECTION_LOCK = 8;

export function ListRow({ title, subtitle, leading, trailing, before, after, href, prefetch, onClick, swipeActions, as = "li", disclosure = false, chevron = true, index = 0, selected, look = "card", className = "" }: RowProps) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const gesture = useRef<{ x: number; y: number; width: number; locked: boolean } | null>(null);
  const swiped = useRef(false);
  const leadingActions = swipeActions?.leading ?? [];
  const trailingActions = swipeActions?.trailing ?? [];
  const maxLeft = leadingActions.length * ACTION_WIDTH;
  const maxRight = trailingActions.length * ACTION_WIDTH;

  const mainClass = `flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2 text-left -outline-offset-2 ${ROW_HEIGHTS[look]}`;
  const main = (
    <>
      {before}
      <span className="min-w-0 flex-1">
        <span className="line-clamp-3 break-words leading-[1.3125rem] desk:text-control">{title}</span>
        {subtitle && <span className="text-small mt-0.5 block text-ink-2">{subtitle}</span>}
      </span>
      {after}
      {(disclosure || (href && chevron)) && <ChevronRight aria-hidden strokeWidth={1.75} className="size-[18px] shrink-0 text-ink-3" />}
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
  const fill = look === "flat" ? "bg-surface desk:bg-ground" : "bg-surface";
  const inner = (
    <div className={`flex items-center gap-3 transition-colors duration-fast ${ROW_LOOKS[look]} ${selected ? "bg-accent-soft" : href || onClick ? `${fill} hover:bg-raised desk:hover:bg-raised` : fill}`}>
      {leading && <span className="shrink-0">{leading}</span>}
      {body}
      {trailing && <span className="flex shrink-0 items-center gap-1.5">{trailing}</span>}
    </div>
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
      className={`text-small flex items-center justify-center font-semibold -outline-offset-2 ${TONES[action.tone]}`}
    >
      {action.label}
    </button>
  );

  const Root = as;
  return (
    <Root
      style={{ "--i": index } as CSSProperties}
      className={`rise relative overflow-hidden ${as === "li" ? "border-t border-line first:border-t-0" : ""} ${className}`}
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
