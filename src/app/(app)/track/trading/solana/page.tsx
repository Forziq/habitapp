import { isMonth } from "@/lib/money";
import { getSolanaJournal, STATS_RANGES } from "@/server/queries";
import { SolanaJournal } from "./SolanaJournal";
import { SideLook } from "../SideLook";

type Search = Promise<{ month?: string; days?: string; tag?: string }>;

export default async function SolanaTradingPage({ searchParams }: { searchParams: Search }) {
  const { month, days, tag } = await searchParams;
  return (
    <SideLook side="solana">
      <SolanaJournal
        {...await getSolanaJournal({
          month: isMonth(month) ? month : undefined,
          range: STATS_RANGES.find((value) => value === days) ?? "month",
          tag: tag || undefined,
        })}
      />
    </SideLook>
  );
}
