import { X } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/Button";
import { IconButton } from "@/components/IconButton";
import { GrowIcon } from "@/components/shell/icons";
import { isMonthPeriod, periodName } from "@/lib/goals";
import { reviewHref } from "@/lib/reviews";
import type { Viewed } from "@/server/services/reviews";
import type { Wrapped } from "@/server/services/wrapped";
import { CardDeck } from "./CardDeck";
import { cardOf } from "./cards";

/** A year or a month, a card at a time. A month goes back to its review. */
export function WrappedPage({ found }: { found: Viewed<Wrapped> }) {
  const { period, today, cards } = found;
  const month = isMonthPeriod(period);
  const name = periodName(period, today);
  const home = month ? reviewHref("month", period) : "/grow";
  if (cards.length === 0) {
    return (
      <div className="flex flex-col gap-6">
        <header className="flex items-center justify-between gap-3">
          <h1 className="eyebrow text-ink-2!">{name}</h1>
          <IconButton label="Close" href={home} icon={<X aria-hidden strokeWidth={1.8} className="size-5" />} />
        </header>
        <EmptyState ring icon={GrowIcon} title="Nothing to look back on" message={`Nothing was logged in ${name}.`}>
          <Button href={home}>Back</Button>
        </EmptyState>
      </div>
    );
  }
  // The year that is ending makes way for the next one.
  const next = !month && today.startsWith(period) ? String(Number(period) + 1) : null;
  return <CardDeck label={name} closeHref={home} cards={cards.map((card) => cardOf(card, found))} finish={next ? { href: `/grow?goal=${next}`, label: `Set a goal for ${next}` } : { href: home, label: "Done" }} />;
}
