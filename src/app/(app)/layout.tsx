import type { ReactNode } from "react";
import { CaptureProvider } from "@/components/Capture";
import { ClassChangesProvider } from "@/components/ClassChanges";
import { PageTransition } from "@/components/PageTransition";
import { AppShell } from "@/components/cockpit/AppShell";
import { SearchProvider } from "@/components/Search";
import { Sidebar } from "@/components/Sidebar";
import { TabBar } from "@/components/TabBar";
import { ToastProvider } from "@/components/Toast";
import { accentStyle } from "@/lib/accent";
import { getShell } from "@/server/queries";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { accent, today, classChanges, ...sidebar } = await getShell();
  return (
    <>
      <style id="accent-style">{accentStyle(accent)}</style>
      <AppShell>
        <ToastProvider>
          <SearchProvider today={today} lists={sidebar.lists}>
            <ClassChangesProvider changes={classChanges}>
              <CaptureProvider>
                <Sidebar {...sidebar} />
                <main className="relative desk:pl-(--sidebar)">
                  <PageTransition>{children}</PageTransition>
                </main>
                <TabBar />
              </CaptureProvider>
            </ClassChangesProvider>
          </SearchProvider>
        </ToastProvider>
      </AppShell>
    </>
  );
}
