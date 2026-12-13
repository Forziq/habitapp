"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { IconButton } from "./IconButton";

/** How far a title level with the buttons scrolls before the bar shows. */
const LEVEL_TITLE_SLACK = 8;

type Props = {
  title: string;
  /** Decoration in front of the title. */
  emoji?: string;
  /** A small line above the title, on desktop. */
  eyebrow?: string;
  /** The desktop title when it differs from the phone's. */
  desktopTitle?: string;
  /** A quieter phone title, where a figure below leads the screen. */
  small?: boolean;
  back?: { href: string; label: string };
  subtitle?: ReactNode;
  /** Icon buttons on the phone. They stay in reach while the page scrolls. */
  actions?: ReactNode;
  /** Defaults to the phone's actions. */
  desktopActions?: ReactNode;
};

/**
 * The page title. On phones it sits in the content; once it has scrolled away a solid bar with
 * the small title fades in behind the back button and the actions, which never move.
 */
export function PageHeader({ title, emoji, eyebrow, desktopTitle = title, small, back, subtitle, actions, desktopActions = actions }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    const node = heading.current;
    if (!node) return;
    const { top, bottom } = node.getBoundingClientRect();
    const headerTop = node.closest("header")!.getBoundingClientRect().top + window.scrollY;
    // The bar takes over once the title is under it: 60 px for a title below the back button,
    // almost at once for a title level with the action buttons.
    const line = Math.round(Math.min(bottom + window.scrollY - LEVEL_TITLE_SLACK, headerTop + 44));
    const observer = new IntersectionObserver(([entry]) => setCompact(!entry.isIntersecting && entry.boundingClientRect.top < line), {
      rootMargin: `${-line}px 0px 0px 0px`,
    });
    if (bottom > top) observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <header>
      {/* Phone: fixed layers */}
      <div
        aria-hidden
        className={`pointer-events-none fixed inset-x-0 top-0 z-20 flex h-[calc(env(safe-area-inset-top)+60px)] items-center justify-center border-b border-line bg-surface pt-[env(safe-area-inset-top)] transition-opacity duration-base desk:hidden ${
          compact ? "opacity-100" : "opacity-0"
        }`}
      >
        <span className="text-head max-w-[50%] truncate">{title}</span>
      </div>
      {/* At rest only the status bar is covered, so content never shows behind the clock. */}
      <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-10 h-[env(safe-area-inset-top)] bg-ground desk:hidden" />
      {(back || actions) && (
        <div
          className={`pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top)] z-30 flex justify-between px-4 transition-transform duration-base desk:hidden ${
            compact ? "translate-y-2" : "translate-y-4"
          }`}
        >
          <span className="pointer-events-auto">
            {back && <IconButton href={back.href} label={`Back to ${back.label}`} icon={<ChevronLeft aria-hidden strokeWidth={1.75} className="size-5" />} />}
          </span>
          <span className="pointer-events-auto flex gap-2">{actions}</span>
        </div>
      )}

      {back && (
        <nav aria-label="Breadcrumb" className="text-small mb-4 hidden items-center gap-2 text-ink-2 desk:flex">
          <Link href={back.href} className="font-semibold text-accent-text hover:underline">{back.label}</Link>
          <span aria-hidden>/</span>
          <span className="truncate">{title}</span>
        </nav>
      )}
      <div className={`flex min-h-11 items-center justify-between gap-4 desk:items-end ${back ? "pt-15 desk:pt-0" : ""}`}>
        <div className={`min-w-0 ${!back && actions ? "max-desk:pr-28" : ""}`}>
          {eyebrow && <p className="text-label mb-1 hidden text-ink-3 desk:block">{eyebrow}</p>}
          <h1 ref={heading} className={small ? "text-label text-ink-3 desk:text-display desk:normal-case desk:text-ink" : "text-display break-words"}>
            {emoji && <span aria-hidden className="mr-[0.3em]">{emoji}</span>}
            {desktopTitle === title ? (
              title
            ) : (
              <>
                <span className="desk:hidden">{title}</span>
                <span className="max-desk:hidden">{desktopTitle}</span>
              </>
            )}
          </h1>
          {subtitle && <div className="text-small mt-1.5 text-ink-2">{subtitle}</div>}
        </div>
        {desktopActions && <div className="hidden shrink-0 items-center gap-2 desk:flex">{desktopActions}</div>}
      </div>
    </header>
  );
}
