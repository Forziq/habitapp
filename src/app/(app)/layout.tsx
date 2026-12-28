import type { ReactNode } from "react";
import { CalmProvider } from "@/components/Calm";
import { CaptureProvider } from "@/components/Capture";
import { ClassChangesProvider } from "@/components/ClassChanges";
import { PageTransition } from "@/components/PageTransition";
import { ReadingProvider } from "@/components/Reading";
import { SearchProvider } from "@/components/Search";
import { AppShell } from "@/components/shell/AppShell";
import { CountVisits } from "@/components/shell/recent";
import { Sidebar } from "@/components/shell/Sidebar";
import { TabBar } from "@/components/shell/TabBar";
import { ToastProvider } from "@/components/Toast";
import { getShell } from "@/server/queries";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { today, classChanges, books, calm, lock, ...sidebar } = await getShell();
  return (
    <AppShell>
      <ToastProvider>
        <SearchProvider today={today} lists={sidebar.lists}>
          <ClassChangesProvider changes={classChanges}>
            <CaptureProvider>
              <ReadingProvider today={today} books={books}>
                <Sidebar {...sidebar} />
                {/* Clipped here and not further in, because a title's colours reach under the sidebar. */}
                <main className="relative overflow-x-clip desk:pl-(--sidebar)">
                  <CalmProvider calm={calm} lock={lock}><PageTransition>{children}</PageTransition></CalmProvider>
                </main>
                <TabBar tradingSide={sidebar.tradingSide} />
                <CountVisits />
              </ReadingProvider>
            </CaptureProvider>
          </ClassChangesProvider>
        </SearchProvider>
      </ToastProvider>
    </AppShell>
  );
}
