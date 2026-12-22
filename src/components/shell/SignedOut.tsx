import type { ReactNode } from "react";
import { NeuralField } from "./NeuralField";

/** Without a session there are no bars: the field takes the whole window and one panel sits in it, with the day beside it on desktop. */
export function SignedOut({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="lifeos">
      <NeuralField />
      <main className="relative flex min-h-dvh items-center justify-center gap-24 px-5 pb-[max(2.5rem,env(safe-area-inset-bottom))] pt-[max(2.5rem,env(safe-area-inset-top))] max-desk:items-start max-desk:pt-[max(18dvh,2.5rem)]">
        <div className="flex w-full max-w-[400px] flex-col items-center gap-5">{children}</div>
        {aside}
      </main>
    </div>
  );
}
