import { Card } from "@/components/Card";
import { Meter } from "@/components/Meter";
import { SegmentedControl } from "@/components/SegmentedControl";
import { hasRoutes, leftText, routeProgress, type Route } from "@/lib/collections";
import type { PlacedTitle } from "@/server/services/collections";

/** How many are seen and how long the rest takes, for the route he's on. */
export function HowFar({ items, route, onRoute }: { items: PlacedTitle[]; route: Route; /** A theme has no routes. */ onRoute?: (route: Route) => void }) {
  const progress = routeProgress(items, route);
  const { done, total } = progress;
  const left = leftText(progress);
  return (
    <Card as="section" aria-label="How far you are" className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p><span className="mono text-[2.5rem] font-medium leading-none tracking-[-0.03em]">{done}</span> <span className="text-ink-2">of <span className="mono">{total}</span></span></p>
        {left && <p className="mono text-sm text-ink-2">{left}</p>}
      </div>
      <Meter part={total === 0 ? 0 : done / total} label={`${done} of ${total} seen`} />
      {onRoute && hasRoutes(items) && <SegmentedControl name="collection-route" legend="Route" hideLegend options={[{ value: "full", label: "Full" }, { value: "short", label: "Short" }]} value={route} onChange={onRoute} />}
    </Card>
  );
}
