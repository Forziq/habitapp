import { createLucideIcon } from "lucide-react";

/** The four spaces' marks, drawn on Lucide's grid. Brain and Grow join the bars once they hold something. */
export const TodayIcon = createLucideIcon("Today", [
  ["circle", { cx: "12", cy: "12", r: "9", key: "outer" }],
  ["circle", { cx: "12", cy: "12", r: "3", fill: "currentColor", key: "inner" }],
]);
export const TrackIcon = createLucideIcon("Track", [["path", { d: "M4 20V10M10 20V4M16 20v-7M22 20H2", key: "bars" }]]);

/** The Life OS mark: three layers, the front one with a node. */
export function LayersMark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 26 26" aria-hidden className="shrink-0 fill-ink">
      <rect x={7} y={2} width={16} height={12} rx={4} opacity={0.2} />
      <rect x={5} y={6} width={16} height={12} rx={4} opacity={0.45} />
      <rect x={3} y={10} width={16} height={12} rx={4} />
      <circle cx={15} cy={16} r={2} className="fill-ground" />
    </svg>
  );
}
