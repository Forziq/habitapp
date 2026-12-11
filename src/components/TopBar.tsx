"use client";

import { ChevronLeft } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { IconButton } from "./IconButton";

type Props = {
  title: string;
  back?: { href: string; label: string };
  actions?: ReactNode;
};

/**
 * Large title in the content. Once it scrolls under the fixed bar, a compact glass
 * bar with the centred title fades in. Back and actions stay visible in both states.
 */
export function TopBar({ title, back, actions }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    const node = heading.current;
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => setCompact(!entry.isIntersecting), {
      rootMargin: "-60px 0px 0px 0px",
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <div
        aria-hidden
        className={`pointer-events-none fixed inset-x-0 top-0 z-20 h-[calc(env(safe-area-inset-top)+12px)] bg-gradient-to-b from-bg to-transparent transition-opacity duration-200 motion-reduce:transition-none desk:left-56 ${
          compact ? "opacity-0" : "opacity-100"
        }`}
      />
      <div
        aria-hidden
        className={`glass pointer-events-none fixed inset-x-0 top-0 z-20 h-[calc(env(safe-area-inset-top)+52px)] rounded-none border-x-0 border-t-0 shadow-none transition-opacity duration-200 motion-reduce:transition-none desk:left-56 ${
          compact ? "opacity-100" : "opacity-0"
        }`}
      />
      <div
        className="pointer-events-none fixed inset-x-0 top-0 z-30 desk:left-56"
        style={{ paddingTop: "env(safe-area-inset-top)" }}
      >
        <div className="relative mx-auto flex h-[52px] max-w-2xl items-center justify-between gap-2 px-4">
          <div className="pointer-events-auto flex min-w-11">
            {back && (
              <IconButton
                href={back.href}
                label={`Back to ${back.label}`}
                icon={<ChevronLeft aria-hidden strokeWidth={1.75} className="size-[22px]" />}
              />
            )}
          </div>
          <div
            aria-hidden
            className={`text-headline max-w-[50%] truncate transition-opacity duration-200 motion-reduce:transition-none ${
              compact ? "opacity-100" : "opacity-0"
            }`}
          >
            {title}
          </div>
          <div className="pointer-events-auto flex min-w-11 justify-end gap-2">{actions}</div>
        </div>
      </div>
      <h1 ref={heading} className="text-large-title pt-14">
        {title}
      </h1>
    </>
  );
}
