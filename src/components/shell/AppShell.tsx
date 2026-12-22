"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { NeuralField } from "./NeuralField";

export function isToday(pathname: string): boolean {
  return pathname === "/";
}

/** Around everything in the app: the neural field, and the page and its bars in front of it. */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="lifeos" data-today={isToday(usePathname()!) ? "" : undefined}>
      <NeuralField />
      {children}
    </div>
  );
}
