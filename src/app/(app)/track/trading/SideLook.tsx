import type { ReactNode } from "react";
import { CalmSide } from "@/components/Calm";
import type { TradingSide } from "@/lib/trading";

/** Around a trading page: the field behind it takes this side's lines, places and colours (lifeos.css), and its results follow this side's lock. */
export function SideLook({ side, children }: { side: TradingSide; children: ReactNode }) {
  return <div data-side={side}><CalmSide side={side}>{children}</CalmSide></div>;
}
