"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

type Props = {
  title: string;
  /** The phone's title when it differs, e.g. the space the chips under it switch between. */
  phoneTitle?: string;
  /** The small line above the title of a page that has no parent, or whose link back is only on the phone. */
  eyebrow?: string;
  back?: { href: string; label: string };
  subtitle?: ReactNode;
  /** Right of the title, e.g. a small switch. On the phone at the far end of its line; where there is no room it goes under it. */
  beside?: ReactNode;
  /** The sidebar says where the page hangs, so on desktop the title can do without the link back. */
  backOnPhoneOnly?: boolean;
  /** Icon buttons on the phone: one action, then the menu. They stay in reach while the page scrolls. */
  actions?: ReactNode;
  /** Defaults to the phone's actions. */
  desktopActions?: ReactNode;
};

const BACK = "-ml-2 inline-flex h-11 items-center gap-0.5 rounded-field pl-1 pr-2.5 text-control font-medium text-accent";

/**
 * The page's title, its parent above it and what can be done beside it. On phones the back link and the actions
 * stay put: once the title has scrolled away, a bar of glass with the small title fades in behind them.
 */
export function PageHeader({ title, phoneTitle = title, eyebrow, back, backOnPhoneOnly, subtitle, beside, actions, desktopActions = actions }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);

  return (
    <header>
      <PhoneBar title={phoneTitle} back={back} actions={actions} heading={heading} />
      <div className="flex min-h-11 items-center desk:min-h-0">
        {back && !backOnPhoneOnly ? (
          <span className="max-desk:hidden"><BackLink {...back} /></span>
        ) : (
          eyebrow && <p className={`eyebrow text-ink-2! ${back ? "max-desk:hidden" : ""}`}>{eyebrow}</p>
        )}
      </div>
      <div className="mt-1 flex items-end justify-between gap-4 desk:mt-0.5">
        <div className="min-w-0 max-desk:flex-1">
          <div className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1.5 desk:justify-start desk:gap-x-5">
            <h1 ref={heading} className="text-display wrap-anywhere">
              {phoneTitle === title ? (
                title
              ) : (
                <>
                  <span className="desk:hidden">{phoneTitle}</span>
                  <span className="max-desk:hidden">{title}</span>
                </>
              )}
            </h1>
            {beside}
          </div>
          {subtitle && <div className="mt-1 text-sm text-ink-2">{subtitle}</div>}
        </div>
        {desktopActions && <div className="hidden shrink-0 items-center gap-3 desk:flex">{desktopActions}</div>}
      </div>
    </header>
  );
}

/** The phone's fixed layers: the link back and the actions, and behind them the bar with the small title once `heading` has scrolled away. */
export function PhoneBar({ title, back, actions, heading }: Pick<Props, "title" | "back" | "actions"> & { heading: RefObject<HTMLHeadingElement | null> }) {
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    const node = heading.current;
    if (!node) return;
    const line = Math.round(node.closest("header")!.getBoundingClientRect().top + window.scrollY + 44);
    const observer = new IntersectionObserver(([entry]) => setCompact(!entry.isIntersecting && entry.boundingClientRect.top < line), {
      rootMargin: `${-line}px 0px 0px 0px`,
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [heading]);

  return (
    <>
      <div
        aria-hidden
        className={`glass glass-bar pointer-events-none fixed inset-x-0 top-0 z-20 flex h-[calc(env(safe-area-inset-top)+60px)] items-center justify-center border-x-0! border-t-0! pt-[env(safe-area-inset-top)] transition-opacity duration-base desk:hidden ${
          compact ? "opacity-100" : "opacity-0"
        }`}
      >
        <span className="text-head max-w-[46%] truncate">{title}</span>
      </div>
      {(back || actions) && (
        <div
          data-compact={compact ? "" : undefined}
          className={`group pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top)] z-30 flex justify-between pl-6 pr-4 transition-transform duration-base desk:hidden ${
            compact ? "translate-y-2" : "translate-y-5"
          }`}
        >
          <span className="pointer-events-auto">{back && <BackLink {...back} />}</span>
          <span className="pointer-events-auto flex gap-2">{actions}</span>
        </div>
      )}
    </>
  );
}

export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} aria-label={`Back to ${label}`} className={BACK}>
      <ChevronLeft aria-hidden strokeWidth={1.8} className="size-5" />
      {label}
    </Link>
  );
}
