import { PRICE_AFTER_LABELS } from "@/lib/trading";
import type { PlanView } from "@/server/services/trade-plans";
import { Fact } from "./shared";

/** What was planned, for the plan's own page and the page of the trade it became. */
export function PlanFacts({ plan }: { plan: PlanView }) {
  const read = (...fields: string[]) => fields.some((field) => plan.fromScreenshot.includes(field));
  const price = (value: string | null) => <span className="mono">{value ?? "–"}</span>;
  return (
    <>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 desk:grid-cols-4">
        <Fact label="Entry" read={read("entryPrice")}>{price(plan.entryPrice)}</Fact>
        <Fact label="Stop" read={read("stopPrice")}>{price(plan.stopPrice)}</Fact>
        <Fact label="Target" read={read("targetPrice")}>{price(plan.targetPrice)}</Fact>
        <Fact label="Size" read={read("size")}>{price(plan.size)}{plan.size && plan.source === "forex" && " lots"}</Fact>
        <Fact label="Setup" read={read("setup")}>{plan.setup?.name ?? "–"}</Fact>
        {read("instrument", "direction") && <Fact label="Instrument" read>{[plan.instrument, plan.direction].filter(Boolean).join(" ")}</Fact>}
        {plan.priceAfter && <Fact label="Price afterwards" read={read("priceAfter")}>{PRICE_AFTER_LABELS[plan.priceAfter]}</Fact>}
      </dl>
      {plan.belief && <Words title="Why I believe in this trade" text={plan.belief} />}
      {plan.cancelIf && <Words title="What would cancel the idea" text={plan.cancelIf} />}
    </>
  );
}

function Words({ title, text }: { title: string; text: string }) {
  return (
    <div>
      <h3 className="font-semibold">{title}</h3>
      <p className="whitespace-pre-line break-words">{text}</p>
    </div>
  );
}
