import { ChevronRight, Wallet } from "lucide-react";
import Link from "next/link";
import { Ring } from "@/components/Ring";
import { formatMoney } from "@/lib/money";
import type { SpentToday as Spent } from "@/server/services/money";

/** The third ring: today's spending against an average day. It fills up, it doesn't scold. Opens today's entries. */
export function SpentToday({ spent: { minor, currency, others, usualMinor }, today }: { spent: Spent; today: string }) {
  const amount = formatMoney(minor, currency);
  const also = others.map((sum) => formatMoney(sum.expense, sum.currency)).join(" and ");
  const usual = usualMinor !== null && formatMoney(Math.round(usualMinor / 100) * 100, currency).replace(/\.00$/, "");
  return (
    <Link href={`/track/money#day-${today}`} className="row pressable flex min-h-22 items-center gap-3.5 rounded-[14px] p-3.5 desk:rounded-2xl desk:px-4.5">
      <Ring node index={2} part={usualMinor === null ? 0 : minor / usualMinor} label={[`${amount} spent today`, also && `and ${also}`, usual && `a usual day is ${usual}`].filter(Boolean).join(", ")} className="size-15">
        <Wallet strokeWidth={1.8} className="size-5" />
      </Ring>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-small text-ink-2">Spent today</span>
        <span className="figure-md leading-8!">{amount}</span>
        {(also || usual) && (
          <span className="text-xs text-ink-3">
            {also && <>and <span className="mono">{also}</span></>}
            {also && usual && " · "}
            {usual && <>a usual day is <span className="mono">{usual}</span></>}
          </span>
        )}
      </span>
      <ChevronRight aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0 text-ink-3" />
    </Link>
  );
}
