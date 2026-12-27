// What a full stop costs, by the risk he set in position size, and how many of them an account still takes.
import { dailyRate } from "@/lib/position-size";
import { lossesLeft } from "@/lib/prop-engine";
import { storedRates } from "./fx-rates";
import { currentPositionSizing } from "./settings";

/** The usual risk of a trade in minor units, and the full losses left today and to the floor. */
export type FullStops = { risk: number; today: number; floor: number };

/** The risk he set in position size, in an account's money. Null without a rate for it. */
function riskPerTrade(currency: string, balance: number): number | null {
  const sizing = currentPositionSizing();
  if (sizing.riskIn === "percent") return Math.round((balance * Number(sizing.risk)) / 100);
  const rate = sizing.currency === currency ? 1 : dailyRate(sizing.currency, currency, storedRates());
  return rate === null ? null : Math.round(Number(sizing.risk) * rate * 100);
}

/** left: what can still be lost before a rule stops the day, and before the floor. Null when the risk isn't known. */
export function fullStops({ currency, balance, today, floor }: { currency: string; balance: number; today: number; floor: number }): FullStops | null {
  const risk = riskPerTrade(currency, balance);
  return risk === null || risk <= 0 ? null : { risk, today: lossesLeft(today, risk), floor: lossesLeft(floor, risk) };
}
