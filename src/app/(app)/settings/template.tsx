import type { ReactNode } from "react";

/** Mounts again on every page, so on desktop each pane fades in while the nav beside it stays still. */
export default function SettingsTemplate({ children }: { children: ReactNode }) {
  return <div className="settings-pane">{children}</div>;
}
