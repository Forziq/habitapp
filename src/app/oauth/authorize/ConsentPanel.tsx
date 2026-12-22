import { Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import { LayersMark } from "@/components/shell/icons";
import { SignedOut } from "@/components/shell/SignedOut";

/** The login page's layout, for the step after it: this app on one side of a thread, the one asking on the other. */
export function ConsentPanel({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  return (
    <SignedOut>
      <div aria-hidden className="flex items-center gap-4">
        <LayersMark size={46} />
        <span className="relative h-px w-16 bg-node"><span className="absolute -top-1.5 left-1/2 size-3 -translate-x-1/2 rounded-full bg-accent ring-4 ring-accent-soft" /></span>
        <span className="row grid size-13 place-items-center rounded-row"><Sparkles strokeWidth={1.8} className="size-6" /></span>
      </div>
      <h1 className="text-display text-center wrap-anywhere">{title}</h1>
      {intro && <p className="text-center text-sm text-ink-2">{intro}</p>}
      <div className="glass glass-strong flex w-full flex-col gap-4 rounded-hero p-6">{children}</div>
    </SignedOut>
  );
}
