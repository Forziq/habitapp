import { Check } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";

/** A part of the cockpit under its small heading. On the phone its node sits on the spine. */
export function Section({ label, title = label, node = "open", aside, className = "", children }: {
  /** Names the region. */
  label: string;
  title?: ReactNode;
  /** filled: where Egor is now. */
  node?: "open" | "filled" | "none";
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={label} className={`flex min-w-0 flex-col gap-2 desk:gap-3 ${className}`}>
      <div className="relative flex min-h-4 items-center justify-between gap-3 desk:px-1">
        {node !== "none" && (
          <span
            aria-hidden
            className={`absolute -left-[19.5px] top-1 size-[7px] rounded-full desk:hidden ${node === "filled" ? "bg-accent" : "border-[1.5px] border-node bg-ground"}`}
          />
        )}
        <h2 className="eyebrow">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** A quiet text button in a heading line: 44 px to touch without making the line taller. */
export const HEADING_ACTION = "-my-3.5 -mr-2 flex min-h-11 min-w-11 items-center justify-center rounded-lg px-2 text-[0.8125rem] font-medium text-accent-text hover:underline";

/** The round tick in front of a row. `icon` replaces the check, e.g. for a timer. */
export function Tick({ done, label, onPress, pressed = done, icon }: {
  done: boolean;
  label: string;
  onPress: (event: MouseEvent<HTMLButtonElement>) => void;
  pressed?: boolean;
  icon?: ReactNode;
}) {
  return (
    <button type="button" aria-label={label} aria-pressed={pressed} onClick={onPress} className="grid size-11 shrink-0 place-items-center rounded-full transition-[scale] duration-fast active:scale-[0.97]">
      <span className={`grid size-6 place-items-center rounded-full border-[1.5px] transition-colors duration-fast ${done ? "border-ok bg-ok text-on-accent" : "border-ink-3 text-ink-2"}`}>
        {icon ?? (
          <svg viewBox="0 0 24 24" aria-hidden className="size-3.5" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 12.5l5 5L20 6.5" strokeDasharray={24} strokeDashoffset={done ? 0 : 24} className="tick-mark" />
          </svg>
        )}
      </span>
    </button>
  );
}

const TAGS = {
  now: "border border-accent bg-accent-soft text-ink",
  done: "bg-ok-soft text-ok-text",
  warn: "bg-warn-soft text-warn-text",
};

export function Tag({ tone, children }: { tone: keyof typeof TAGS; children: ReactNode }) {
  return <span className={`shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium ${TAGS[tone]}`}>{children}</span>;
}

/** What a row holds: a tick, two lines and something at the end. */
export const ROW = "row flex h-16 items-center gap-1 rounded-[14px] pl-1 pr-3 desk:h-17 desk:gap-1.5 desk:rounded-2xl desk:pl-1.5 desk:pr-3.5";
export const ROWS = "flex flex-col gap-2 desk:gap-2.5";

/** A row's name and the figures under it, cut short rather than wrapped. */
export function RowText({ title, detail, done }: { title: ReactNode; detail?: ReactNode; done?: boolean }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className={`truncate font-medium ${done ? "text-ink-3 line-through" : ""}`}>{title}</span>
      {detail && <span className="small-mono truncate text-ink-3">{detail}</span>}
    </span>
  );
}

export function Done() {
  return (
    <Tag tone="done">
      <span className="flex items-center gap-1">
        <Check aria-hidden strokeWidth={3} className="size-3" />
        Done
      </span>
    </Tag>
  );
}
