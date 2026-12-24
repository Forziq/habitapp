import type { ReactNode } from "react";
import type { TradingSide } from "@/lib/trading";

/** Around a trading page: the field behind it takes this side's lines, places and colours (lifeos.css). */
export function SideLook({ side, children }: { side: TradingSide; children: ReactNode }) {
  return <div data-side={side}>{children}</div>;
}
