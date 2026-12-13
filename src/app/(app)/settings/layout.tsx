import type { ReactNode } from "react";
import { SettingsNav } from "./SettingsNav";

export default function SettingsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="desk:flex desk:items-start desk:gap-8">
      <SettingsNav />
      <div className="min-w-0 flex-1 desk:pt-13">{children}</div>
    </div>
  );
}
