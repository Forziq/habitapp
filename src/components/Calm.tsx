"use client";

import { Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, use, useMemo, useState, type ReactNode } from "react";
import { dayPath, type TradingSide } from "@/lib/trading";
import { AFTER_WRAP_UP, DEFAULT_CALM, lockedCalm, type TradingCalm, type TradingLock } from "@/lib/trading-calm";
import { Button } from "./Button";

type Calm = {
  calm: TradingCalm;
  /** What trades came to in money isn't shown: only R, or won and lost. */
  hidden: boolean;
  /** Nothing of what they came to is shown, in R or words either, until the day is wrapped up. Never on Solana's side. */
  locked: boolean;
  show: (money: boolean) => void;
};

const NO_LOCK: TradingLock = { locked: false, date: "" };
const CalmContext = createContext<{ open: Calm; shut: Calm; lock: TradingLock }>({ open: { calm: DEFAULT_CALM, hidden: true, locked: false, show: () => {} }, shut: { calm: lockedCalm(DEFAULT_CALM), hidden: true, locked: true, show: () => {} }, lock: NO_LOCK });
const SideContext = createContext<TradingSide>("futures_forex");

/** Settings → Trading, for every trading figure. Money he asked to see stays until he leaves Trading. */
export function CalmProvider({ calm, lock, children }: { calm: TradingCalm; lock: TradingLock; children: ReactNode }) {
  const trading = usePathname()?.startsWith("/track/trading") ?? false;
  const [shown, show] = useState(false);
  if (shown && !trading) show(false);
  const hidden = calm.lead !== "money" && !shown;
  const { locked, date } = lock;
  const value = useMemo(() => ({ open: { calm, hidden, locked: false, show }, shut: { calm: lockedCalm(calm), hidden: true, locked: true, show }, lock: { locked, date } }), [calm, hidden, locked, date]);
  return <CalmContext value={value}>{children}</CalmContext>;
}

/** Says which side the figures inside are from. Around them it's futures and forex, the one that can be locked. */
export function CalmSide({ side, children }: { side: TradingSide; children: ReactNode }) {
  return <SideContext value={side}>{children}</SideContext>;
}

export function useCalm(): Calm {
  const { open, shut, lock } = use(CalmContext);
  return use(SideContext) === "futures_forex" && lock.locked ? shut : open;
}

/** Shows the money, or puts it away again. Nothing when money leads anyway, and none while it's locked. */
export function MoneyToggle({ className = "" }: { className?: string }) {
  const { calm, hidden, locked, show } = useCalm();
  if (locked || calm.lead === "money") return null;
  const Icon = hidden ? Eye : EyeOff;
  return (
    <Button variant="ghost" size="small" onClick={() => show(hidden)} className={className}>
      <Icon aria-hidden strokeWidth={1.8} className="size-4.5" />{hidden ? "Show money" : "Hide money"}
    </Button>
  );
}

/** In place of a result that is locked. It opens the day whose wrap-up brings it back. */
export function AfterWrapUp({ className = "" }: { className?: string }) {
  const { lock } = use(CalmContext);
  return (
    <Link href={`${dayPath("futures_forex", lock.date)}#wrap-up`} className={`text-small inline-flex min-h-11 items-center gap-2 text-ink-2 underline decoration-ink-3 underline-offset-4 ${className}`}>
      <EyeOff aria-hidden strokeWidth={1.8} className="size-4 shrink-0" />{AFTER_WRAP_UP}
    </Link>
  );
}

/** One folded line in place of a whole part of a page. */
export function LockedLine({ title, className = "" }: { title: ReactNode; className?: string }) {
  return (
    <div className={`flex min-h-14 flex-wrap items-center justify-between gap-x-4 py-1 ${className}`}>
      <h2 className="text-[0.9375rem] font-medium">{title}</h2>
      <AfterWrapUp />
    </div>
  );
}
