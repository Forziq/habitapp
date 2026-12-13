import type { ReactNode } from "react";
import { PageTransition } from "@/components/PageTransition";
import { SearchProvider } from "@/components/Search";
import { Sidebar } from "@/components/Sidebar";
import { TabBar } from "@/components/TabBar";
import { ToastProvider } from "@/components/Toast";
import { accentStyle } from "@/lib/accent";
import { getShell } from "@/server/queries";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { accent, today, ...sidebar } = await getShell();
  return (
    <>
      <style id="accent-style">{accentStyle(accent)}</style>
      <ToastProvider>
        <SearchProvider today={today} lists={sidebar.lists}>
          <Sidebar {...sidebar} />
          <main className="desk:pl-(--sidebar)">
            <PageTransition>{children}</PageTransition>
          </main>
          <TabBar />
        </SearchProvider>
      </ToastProvider>
    </>
  );
}
