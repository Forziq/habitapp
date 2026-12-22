import type { ReactNode } from "react";
import { CaptureProvider } from "@/components/Capture";
import { ClassChangesProvider } from "@/components/ClassChanges";
import { PageTransition } from "@/components/PageTransition";
import { SearchProvider } from "@/components/Search";
import { AppShell } from "@/components/shell/AppShell";
import { Sidebar } from "@/components/shell/Sidebar";
import { TabBar } from "@/components/shell/TabBar";
import { ToastProvider } from "@/components/Toast";
import { getShell } from "@/server/queries";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { today, classChanges, ...sidebar } = await getShell();
  return (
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
  );
}
