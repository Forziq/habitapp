import type { ReactNode } from "react";
import { Logo } from "@/components/Logo";

/** The login page's layout, for the step after it. */
export function ConsentPanel({ title, intro, children }: { title: string; intro: string; children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center px-5 pb-[max(2.5rem,env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))] desk:justify-center">
      <div className="flex w-full max-w-md flex-1 flex-col gap-5 desk:max-w-[400px] desk:flex-none">
        <p className="flex items-center gap-2.5 text-[1.375rem] font-bold leading-7 tracking-[-0.02em] max-desk:mt-16">
          <Logo size={30} />
          Habit
        </p>
        <div className="flex flex-col gap-5 desk:rounded-card desk:border desk:border-line desk:bg-surface desk:p-7">
          <div>
            <h1 className="text-display break-words desk:text-2xl">{title}</h1>
            <p className="mt-1.5 text-ink-2 desk:text-small desk:mt-1">{intro}</p>
          </div>
          {children}
        </div>
      </div>
    </main>
  );
}
