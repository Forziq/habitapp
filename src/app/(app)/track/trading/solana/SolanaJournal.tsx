"use client";

import { CalendarSearch, Tags, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { Menu, type MenuItem } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { monthName } from "@/lib/dates";
import { journalPath } from "@/lib/trading";
import type { SolanaJournalData } from "@/server/queries";
import { Days, OpenDaySheet } from "../Days";
import { FilterBar } from "../FilterBar";
import { SessionCard } from "../SessionCard";
import { SideSwitch } from "../SideSwitch";
import { WrapUpCard } from "../WrapUp";
import { OpenPositions } from "./OpenPositions";
import { SolanaBreakdown, SolanaHero } from "./SolanaStats";

const PATH = journalPath("solana");
const WALLET_PAGE = "/settings/solana";

/** The Solana side of the journal: what the wallet's trades came to, what is still open, then the month's days. Every trade comes from the chain. */
export function SolanaJournal(props: SolanaJournalData) {
  const { today, month, range, tag, current, open, stats, lists, wallet, now } = props;
  const router = useRouter();
  const [finding, setFinding] = useState(false);
  const thisMonth = today.slice(0, 7);

  /** What the address holds, apart from the filter. */
  const place = { ...(month !== thisMonth && { month }), ...(range !== "90" && { days: range }) };
  function go(change: { month?: string; days?: string }) {
    const next = { ...place, ...(tag && { tag }), ...change };
    const query = new URLSearchParams(Object.entries(next).filter(([key, value]) => value !== (key === "month" ? thisMonth : key === "days" ? "90" : ""))).toString();
    router.replace(query ? `${PATH}?${query}` : PATH, { scroll: false });
  }

  const more: MenuItem[] = [
    { label: "Tags and rules", icon: Tags, onSelect: () => router.push("/track/trading/lists?side=solana") },
    { label: "Open another day", icon: CalendarSearch, onSelect: () => setFinding(true) },
    { label: "Wallet settings", icon: Wallet, onSelect: () => router.push(WALLET_PAGE) },
  ];
  const menu = <Menu label="More" items={more} />;
  const header = (
    <>
      <PageHeader title="Trading" back={{ href: "/track", label: "Track" }} actions={menu} desktopActions={<><SideSwitch side="solana" className="w-72" />{menu}</>} />
      <SideSwitch side="solana" className="-mt-2 desk:hidden" />
    </>
  );

  if (!wallet.wallet) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Card hero className="p-5 desk:p-7">
          <EmptyState icon={Wallet} title="No wallet yet" message="Add its public address and its trades fill this page.">
            <Button href={WALLET_PAGE}>Add your wallet</Button>
          </EmptyState>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {header}
      <SolanaHero
        stats={stats}
        wallet={wallet}
        now={now}
        range={range}
        ranges={[{ value: "month", label: monthName(month, today) }, { value: "90", label: "90 days" }, { value: "all", label: "All" }]}
        onRange={(days) => go({ days })}
      />
      <div className="flex flex-col gap-6 desk:grid desk:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] desk:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          <SessionCard day={current} />
          <OpenPositions positions={open} now={now} />
          <WrapUpCard day={current} isToday />
        </div>
        <section aria-label="Days" className="flex min-w-0 flex-col gap-6">
          <FilterBar path={PATH} groups={[{ key: "tag", legend: "Tag", options: lists.tags.map(({ name }) => ({ value: name, label: name })), value: tag, none: "Any tag" }]} keep={place} />
          <Days side="solana" today={today} days={props.days} next={props.next} filtered={tag !== ""} currency={stats.currency} month={month} weekStart={props.weekStart} onMonth={(next) => go({ month: next })} />
        </section>
      </div>
      <SolanaBreakdown stats={stats} />
      <OpenDaySheet open={finding} side="solana" today={today} onClose={() => setFinding(false)} />
    </div>
  );
}
