import type { ReactNode } from "react";
import { SettingsNav } from "./SettingsNav";

export default function SettingsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="mb-6 max-desk:hidden">
        <p className="eyebrow text-ink-2!">Life OS</p>
        <h1 className="text-display mt-0.5">Settings</h1>
      </header>
      <div className="desk:flex desk:items-start desk:gap-8">
        <SettingsNav />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </>
  );
}
