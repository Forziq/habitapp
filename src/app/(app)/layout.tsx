import type { ReactNode } from "react";
import { TabBar } from "@/components/TabBar";
import { ToastProvider } from "@/components/Toast";
import { accentStyle } from "@/lib/accent";
import { getAppContext } from "@/server/queries";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { settings } = await getAppContext();
  return (
    <div className="min-h-dvh">
      <style id="accent-style">{accentStyle(settings.accent)}</style>
      <ToastProvider>
        <TabBar />
        <main className="mx-auto max-w-2xl px-4 pb-[calc(7.5rem+env(safe-area-inset-bottom))] pt-[calc(1.5rem+env(safe-area-inset-top))] min-[428px]:px-5 desk:ml-56 desk:max-w-none desk:px-10 desk:pb-10">
          <div className="mx-auto max-w-2xl">{children}</div>
        </main>
      </ToastProvider>
    </div>
  );
}
