import { PRICE_AFTER_LABELS } from "@/lib/trading";
import type { PlanView } from "@/server/services/trade-plans";
import { Fact } from "./shared";

/** What was planned, as figures. */
export function PlanFacts({ plan }: { plan: PlanView }) {
  const read = (...fields: string[]) => fields.some((field) => plan.fromScreenshot.includes(field));
  const price = (value: string | null) => <span className="mono">{value ?? "–"}</span>;
  return (
    <dl className="grid grid-cols-3 gap-x-3 gap-y-4">
      <Fact label="Entry" read={read("entryPrice")}>{price(plan.entryPrice)}</Fact>
      <Fact label="Stop" read={read("stopPrice")}>{price(plan.stopPrice)}</Fact>
      <Fact label="Target" read={read("targetPrice")}>{price(plan.targetPrice)}</Fact>
      <Fact label="Size" read={read("size")}>{price(plan.size)}{plan.size && plan.source === "forex" && " lots"}</Fact>
      <Fact label="Setup" read={read("setup")}>{plan.setup?.name ?? "–"}</Fact>
      {read("instrument", "direction") && <Fact label="Instrument" read>{[plan.instrument, plan.direction].filter(Boolean).join(" ")}</Fact>}
      {plan.priceAfter && <Fact label="Afterwards" read={read("priceAfter")}>{PRICE_AFTER_LABELS[plan.priceAfter]}</Fact>}
    </dl>
  );
}

/** Why the trade was worth planning: the biggest thing on a plan's page, and quiet on its trade's. */
export function PlanWords({ plan, quiet }: { plan: PlanView; quiet?: boolean }) {
  return (
    <>
      <div>
        <h2 className="eyebrow">Why I believe in this trade</h2>
        <p className={plan.belief ? `mt-1.5 whitespace-pre-line wrap-anywhere ${quiet ? "" : "text-xl font-medium leading-7"}` : "mt-1.5 text-ink-2"}>{plan.belief ?? "Nothing written"}</p>
      </div>
      {plan.cancelIf && (
        <div>
          <h2 className="eyebrow">What would cancel it</h2>
          <p className="mt-1.5 whitespace-pre-line wrap-anywhere">{plan.cancelIf}</p>
        </div>
      )}
    </>
  );
}
