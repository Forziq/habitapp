"use client";

import { Eye, EyeOff } from "lucide-react";
import { usePathname } from "next/navigation";
import { createContext, use, useMemo, useState, type ReactNode } from "react";
import { DEFAULT_CALM, type TradingCalm } from "@/lib/trading-calm";
import { Button } from "./Button";

type Calm = { calm: TradingCalm; /** What trades came to in money isn't shown: only R, or won and lost. */ hidden: boolean; show: (money: boolean) => void };

const CalmContext = createContext<Calm>({ calm: DEFAULT_CALM, hidden: true, show: () => {} });

/** Settings → Trading, for every trading figure. Money he asked to see stays until he leaves Trading. */
export function CalmProvider({ calm, children }: { calm: TradingCalm; children: ReactNode }) {
  const trading = usePathname()?.startsWith("/track/trading") ?? false;
  const [shown, show] = useState(false);
  if (shown && !trading) show(false);
  const hidden = calm.lead !== "money" && !shown;
  return <CalmContext value={useMemo(() => ({ calm, hidden, show }), [calm, hidden])}>{children}</CalmContext>;
}

export const useCalm = () => use(CalmContext);

/** Shows the money, or puts it away again. Nothing when money leads anyway. */
export function MoneyToggle({ className = "" }: { className?: string }) {
  const { calm, hidden, show } = useCalm();
  if (calm.lead === "money") return null;
  const Icon = hidden ? Eye : EyeOff;
  return (
    <Button variant="ghost" size="small" onClick={() => show(hidden)} className={className}>
      <Icon aria-hidden strokeWidth={1.8} className="size-4.5" />{hidden ? "Show money" : "Hide money"}
    </Button>
  );
}
