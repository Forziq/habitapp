import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useCalm } from "@/components/Calm";
import { formatMoney } from "@/lib/money";
import { formatPnl } from "@/lib/trading";
import type { AccountBalance } from "@/server/services/balances";
import { toneOf } from "./shared";

/** What each account holds now, by its closed trades. The position size starts from the same figure. Until the wrap-up there's no list. */
export function Balances({ accounts }: { accounts: AccountBalance[] }) {
  const { hidden, locked } = useCalm();
  if (accounts.length === 0 || locked) return null;
  return (
    <ul aria-label="Balance" className="border-b border-line desk:flex">
      {accounts.map(({ accountId, name, stage, currency, balance, profit }) => (
        <li key={accountId} className="min-w-0 border-t border-line first:border-t-0 desk:flex-1 desk:border-l desk:border-t-0 desk:first:border-l-0">
          <Link href={`/track/trading/account/${accountId}`} className="flex min-h-16 items-center gap-3 px-5 py-3 -outline-offset-2 hover:bg-row desk:px-6">
            <span className="min-w-0 flex-1">
              <span className="block font-medium wrap-anywhere">{name}</span>
              <span className="text-small block text-ink-2">{stage}</span>
            </span>
            <span className="shrink-0 text-right">
              <span className="sr-only">Balance </span>
              <span className="mono block text-[1.375rem] font-medium leading-7 tracking-[-0.03em]">{formatMoney(balance, currency)}</span>
              {/* What it made is a result, so it waits with the rest of the money. */}
              <span className="text-small block text-ink-2">{hidden || profit === 0 ? "balance" : <><span className={`mono ${toneOf(profit)}`}>{formatPnl(profit, currency)}</span> since the start</>}</span>
            </span>
            <ChevronRight aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0 text-ink-3" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
