"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Field } from "./Field";

/** Today is the cockpit: it has the Life OS look, from the field behind it to its bars and sheets. */
export function isCockpit(pathname: string): boolean {
  return pathname === "/";
}

/** Around everything in the app, so what sits outside the page (bars, toasts, Capture) changes look with it. */
export function AppShell({ children }: { children: ReactNode }) {
  const cockpit = isCockpit(usePathname()!);
  return (
    <div className={cockpit ? "lifeos" : undefined}>
      {cockpit && <Field />}
      {children}
    </div>
  );
}
