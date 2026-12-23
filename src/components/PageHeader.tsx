"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";

type Props = {
  title: string;
  /** The phone's title when it differs, e.g. the space the chips under it switch between. */
  phoneTitle?: string;
  /** The small line above the title of a page that has no parent. */
  eyebrow?: string;
  back?: { href: string; label: string };
  subtitle?: ReactNode;
  /** Right of the title, e.g. a switch between two halves of the page. Where there is no room it goes under it. */
  beside?: ReactNode;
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
export function PageHeader({ title, phoneTitle = title, eyebrow, back, subtitle, beside, actions, desktopActions = actions }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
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
  }, []);

  return (
    <header>
      {/* Phone: fixed layers */}
      <div
        aria-hidden
        className={`glass glass-bar pointer-events-none fixed inset-x-0 top-0 z-20 flex h-[calc(env(safe-area-inset-top)+60px)] items-center justify-center border-x-0! border-t-0! pt-[env(safe-area-inset-top)] transition-opacity duration-base desk:hidden ${
          compact ? "opacity-100" : "opacity-0"
        }`}
      >
        <span className="text-head max-w-[46%] truncate">{phoneTitle}</span>
      </div>
      {(back || actions) && (
        <div
          className={`pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top)] z-30 flex justify-between pl-6 pr-4 transition-transform duration-base desk:hidden ${
            compact ? "translate-y-2" : "translate-y-5"
          }`}
        >
          <span className="pointer-events-auto">{back && <BackLink {...back} />}</span>
          <span className="pointer-events-auto flex gap-2">{actions}</span>
        </div>
      )}

      <div className="flex min-h-11 items-center desk:min-h-0">
        {back ? (
          <span className="max-desk:hidden"><BackLink {...back} /></span>
        ) : (
          eyebrow && <p className="eyebrow text-ink-2!">{eyebrow}</p>
        )}
      </div>
      <div className="mt-1 flex items-end justify-between gap-4 desk:mt-0.5">
        <div className="min-w-0 max-desk:flex-1">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3 desk:gap-x-6">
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

function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} aria-label={`Back to ${label}`} className={BACK}>
      <ChevronLeft aria-hidden strokeWidth={1.8} className="size-5" />
      {label}
    </Link>
  );
}
