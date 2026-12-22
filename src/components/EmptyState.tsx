import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Ring } from "./Ring";

/** An icon, one line and one clear next step. */
export function EmptyState({ icon: Icon, title, message, ring, children, className = "py-12" }: {
  icon: LucideIcon;
  title: string;
  message?: ReactNode;
  /** Draws the icon in a ring that has yet to fill. */
  ring?: boolean;
  /** The way on: one button, two at most. */
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-col items-center gap-5 px-2 text-center ${className}`}>
      <span aria-hidden>
        {ring ? <Ring part={0} node label="" className="size-28"><Icon strokeWidth={1.5} className="size-8" /></Ring> : <Icon strokeWidth={1.2} className="size-14 text-ink-2" />}
      </span>
      <div className="flex max-w-sm flex-col gap-1">
        <p className="text-title text-balance">{title}</p>
        {message && <p className="text-sm text-ink-2">{message}</p>}
      </div>
      {children}
    </div>
  );
}
