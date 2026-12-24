import { createLucideIcon } from "lucide-react";

/** The four spaces' marks, drawn on Lucide's grid. */
export const TodayIcon = createLucideIcon("Today", [
  ["circle", { cx: "12", cy: "12", r: "9", key: "outer" }],
  ["circle", { cx: "12", cy: "12", r: "3", fill: "currentColor", key: "inner" }],
]);
export const TrackIcon = createLucideIcon("Track", [["path", { d: "M4 20V10M10 20V4M16 20v-7M22 20H2", key: "bars" }]]);
export const BrainIcon = createLucideIcon("Brain", [
  ["path", { d: "m10.586 5.414-5.172 5.172M18.586 13.414l-5.172 5.172M6 12h12", key: "links" }],
  ["circle", { cx: "12", cy: "20", r: "2", key: "south" }],
  ["circle", { cx: "12", cy: "4", r: "2", key: "north" }],
  ["circle", { cx: "20", cy: "12", r: "2", key: "east" }],
  ["circle", { cx: "4", cy: "12", r: "2", key: "west" }],
]);
export const GrowIcon = createLucideIcon("Grow", [
  ["path", { d: "M14 9.536V7a4 4 0 0 1 4-4h1.5a.5.5 0 0 1 .5.5V5a4 4 0 0 1-4 4 4 4 0 0 0-4 4c0 2 1 3 1 5a5 5 0 0 1-1 3", key: "stem" }],
  ["path", { d: "M4 9a5 5 0 0 1 8 4 5 5 0 0 1-8-4", key: "leaf" }],
  ["path", { d: "M5 21h14", key: "ground" }],
]);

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
