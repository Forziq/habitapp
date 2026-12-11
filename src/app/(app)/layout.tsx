import type { CSSProperties, ReactNode } from "react";
import { AppNav } from "@/components/AppNav";
import { ToastProvider } from "@/components/Toast";
import { getAppContext } from "@/server/queries";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { settings } = await getAppContext();
  return (
    <div style={{ "--accent": settings.accent } as CSSProperties} className="min-h-dvh">
      <ToastProvider>
        <AppNav />
        <main className="mx-auto max-w-2xl px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-[calc(1.5rem+env(safe-area-inset-top))] md:ml-56 md:max-w-none md:px-10 md:pb-10">
          <div className="mx-auto max-w-2xl">{children}</div>
        </main>
      </ToastProvider>
    </div>
  );
}
