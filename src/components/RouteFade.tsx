"use client";

import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, type ReactNode } from "react";

/**
 * Fades the new page in when the route changes, before it is painted, so a tab
 * switch reads as one movement with the tab bar lens. Opacity only: a transform
 * here would trap the fixed top bar inside the page while it runs.
 */
export function RouteFade({ children, className }: { children: ReactNode; className?: string }) {
  const pathname = usePathname();
  const ref = useRef<HTMLDivElement>(null);
  const previous = useRef(pathname);

  useLayoutEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    ref.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: reduced ? 150 : 260, easing: "ease-out" });
  }, [pathname]);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
