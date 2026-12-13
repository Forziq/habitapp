import { createLucideIcon } from "lucide-react";

/** Two rings: not in Lucide, drawn on its grid. */
export const HabitsIcon = createLucideIcon("Habits", [
  ["circle", { cx: "12", cy: "12", r: "9", key: "outer" }],
  ["circle", { cx: "12", cy: "12", r: "4", key: "inner" }],
]);
