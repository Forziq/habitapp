"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { NeuralField } from "./NeuralField";
import { isAlone } from "./places";

export function isToday(pathname: string): boolean {
  return pathname === "/";
}

/** Around everything in the app: the neural field, and the page and its bars in front of it. */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname()!;
  return (
    <div className="lifeos" data-today={isToday(pathname) ? "" : undefined} data-alone={isAlone(pathname) ? "" : undefined}>
      <NeuralField />
      {children}
    </div>
  );
}
