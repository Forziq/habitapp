import { Fragment, type MouseEvent, type ReactNode } from "react";
import { SpineNode } from "@/components/Section";
import { TickMark } from "@/components/Tick";

/** One of the page's two big lists: a glass panel with its ring in the heading. */
export function Panel({ label, status, ring, action, node = "open", className = "", children }: {
  /** Names the region and is its heading. */
  label: string;
  /** A few words under the heading. */
  status: string;
  ring: ReactNode;
  action?: ReactNode;
  /** filled: where the day starts. */
  node?: "open" | "filled";
  className?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={label} className={`glass glass-strong relative flex min-w-0 flex-col rounded-hero pb-2 desk:pb-3 ${className}`}>
      <SpineNode filled={node === "filled"} className="top-10 -ml-px" />
      <div className="flex items-center gap-3.5 p-4 desk:gap-4.5 desk:px-6 desk:pb-4.5 desk:pt-6">
        {ring}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h2 className="text-[1.375rem] font-semibold leading-7 tracking-[-0.02em] desk:text-[1.625rem] desk:leading-8">{label}</h2>
          <p className="text-sm text-ink-2">{status}</p>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** The rows of a panel, divided by lines. */
export const PANEL_ROWS = "flex flex-col divide-y divide-line border-t border-line";
export const PANEL_ROW = "flex min-h-18 items-center gap-1.5 py-2 pl-2 pr-4 desk:min-h-21 desk:gap-2.5 desk:pl-4 desk:pr-6";
/** The part of a row that opens it. */
export const PANEL_OPEN = "flex min-h-11 min-w-0 flex-1 items-center self-stretch rounded-lg text-left -outline-offset-2";
/** Text or a card inside a panel, in line with its rows. */
export const PANEL_NOTE = "mx-4 mb-2 desk:mx-6 desk:mb-3";

/** A quiet text button in a heading line: 44 px to touch without making the line taller. */
export const HEADING_ACTION = "-my-3.5 -mr-2 flex min-h-11 min-w-11 items-center justify-center rounded-lg px-2 text-[0.8125rem] font-medium text-accent hover:underline";

/** The round tick in front of a panel's row. `icon` replaces the check, e.g. for a timer. */
export function Tick({ done, label, onPress, pressed = done, icon, pop }: {
  done: boolean;
  label: string;
  onPress: (event: MouseEvent<HTMLButtonElement>) => void;
  pressed?: boolean;
  icon?: ReactNode;
  /** Just ticked. */
  pop?: boolean;
}) {
  return (
    <button type="button" aria-label={label} aria-pressed={pressed} onClick={onPress} className="grid size-11 shrink-0 place-items-center rounded-full transition-[scale] duration-fast active:scale-[0.97] desk:size-12">
      <TickMark done={done} icon={icon} pop={pop} className="size-7" />
    </button>
  );
}

/** A small row on its own: an icon, two lines and something at the end. */
export const ROW = "row flex h-16 items-center gap-1 rounded-[14px] pl-1 pr-3 desk:h-17 desk:gap-1.5 desk:rounded-2xl desk:pl-1.5 desk:pr-3.5";

/** A small row's name and the figures under it, cut short rather than wrapped. */
export function RowText({ title, detail }: { title: ReactNode; detail?: ReactNode }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="truncate font-medium">{title}</span>
      {detail && <span className="small-mono truncate text-ink-3">{detail}</span>}
    </span>
  );
}

/** A panel row's name and figures, large and wrapped so nothing is cut off. `detail` breaks between its " · " parts, or between those given. */
export function PanelText({ title, detail, done, quiet }: { title: string; detail: string | ReactNode[]; done?: boolean; /** Nothing to do about it today. */ quiet?: boolean }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className={`break-words text-[1.0625rem] font-medium leading-6 desk:text-[1.1875rem] desk:leading-7 ${done ? "text-ink-3 line-through" : quiet ? "text-ink-2" : ""}`}>{title}</span>
      <span className="small-mono text-[0.8125rem]! leading-4.5! text-ink-3 desk:text-sm! desk:leading-5!">
        {(typeof detail === "string" ? detail.split(" · ") : detail).map((part, index, all) => (
          <Fragment key={index}>
            <span className="inline-block">{part}{index < all.length - 1 && " ·"}</span>{" "}
          </Fragment>
        ))}
      </span>
    </span>
  );
}
