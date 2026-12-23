// How many lots to trade so that hitting the stop loses no more than the risk chosen. Forex pairs and gold.
import { z } from "zod";
import type { Direction } from "./trading";
import { CURRENCIES, LOT_UNITS, parsePair } from "./forex";

export const ACCOUNT_CURRENCIES = ["EUR", "USD", "GBP", "CHF", "JPY", "AUD", "CAD", "NZD"] as const;
export const RISK_IN = ["percent", "amount"] as const;
export type RiskIn = (typeof RISK_IN)[number];

const decimal = z.string().regex(/^\d{1,12}(\.\d{1,8})?$/, "Use a number like 10000 or 0.5.").refine((value) => Number(value) > 0, "It must be above 0.");

/** What the calculator remembers between uses. */
export const positionSizing = z.strictObject({
  currency: z.enum(ACCOUNT_CURRENCIES).describe("The trading account's currency."),
  balance: decimal.nullable().describe("The account's balance, as Egor last typed it. null: not given yet."),
  riskIn: z.enum(RISK_IN),
  risk: decimal.describe("What a trade may lose: a percentage of the balance, or an amount in the account's currency."),
  ounces: decimal.describe("Ounces of gold in one lot at his broker."),
});
export type PositionSizing = z.output<typeof positionSizing>;
export const DEFAULT_POSITION_SIZING: PositionSizing = { currency: "EUR", balance: null, riskIn: "percent", risk: "1", ounces: "100" };

/** What one euro buys, on a day. */
export type DailyRates = { date: string; rates: Record<string, number> };

/** pip is null for gold: brokers don't agree on one, so its distances are in money. */
export type Sized = { base: string; quote: string; pip: number | null };

export const isGold = ({ base }: Sized) => base === "XAU";

/** A pair, or gold as "XAUUSD", "xau/usd" or "Gold". Null for anything else. */
export function parseSized(instrument: string): Sized | null {
  const name = instrument.trim().toUpperCase();
  if (/^GOLD(?![A-Z])/.test(name)) return { base: "XAU", quote: "USD", pip: null };
  const quote = name.match(/^XAU[/_\- ]?([A-Z]{3})/)?.[1];
  if (quote) return CURRENCIES.includes(quote) ? { base: "XAU", quote, pip: null } : null;
  return parsePair(instrument);
}

/** Numbers are plain decimals above 0, as text. Null where nothing usable was typed. */
export type SizeInput = {
  instrument: string;
  entryPrice: string | null;
  stopPrice: string | null;
  /** In place of the two prices: pips for a pair, money an ounce for gold. */
  distance: string | null;
  balance: string | null;
  currency: string;
  riskIn: RiskIn;
  risk: string | null;
  ounces: string;
  /** What one unit of the quote currency is worth in the account's. Wins over the day's rate. */
  rate: string | null;
  daily: DailyRates | null;
};

export type Conversion = { from: string; to: string; rate: number; source: "price" | "daily" | "typed" };

export type Size = {
  /** Rounded down to 0.01. 0: even the smallest size risks more than asked. */
  lots: number;
  /** Units of the base currency, or ounces. */
  units: number;
  /** Entry to stop, as a price. */
  distance: number;
  pips: number | null;
  /** What was asked for, what these lots lose at the stop, and what 0.01 lots would, in the account's currency. */
  asked: number;
  atRisk: number;
  smallest: number;
  /** Null when the instrument is quoted in the account's currency. */
  conversion: Conversion | null;
};

export const PROBLEMS = {
  instrument: "Type a currency pair or gold, like EURUSD or XAUUSD.",
  stop: "Add the entry and the stop.",
  stop_at_entry: "The stop is at the entry.",
  balance: "Add your balance.",
  risk: "Add what you want to risk.",
  too_much: "That risks more than your balance.",
  rate: "There’s no exchange rate for this one. Type it in.",
} as const;
export type Problem = keyof typeof PROBLEMS;

/** Which way a trade goes, by the side its stop is on. Null without both prices. */
export function sideOf(entryPrice: string | null, stopPrice: string | null): Direction | null {
  if (entryPrice === null || stopPrice === null || Number(entryPrice) === Number(stopPrice)) return null;
  return Number(stopPrice) < Number(entryPrice) ? "long" : "short";
}

/** The first eight decimals: past them it's only what binary fractions add. */
const clean = (value: number) => Number(value.toFixed(8));

/** What one unit of a currency was worth in another that day. Null without a rate for both. */
export function dailyRate(from: string, to: string, daily: DailyRates | null): number | null {
  const perEuro = (code: string) => (code === "EUR" ? 1 : daily?.rates[code]);
  const [a, b] = [perEuro(from), perEuro(to)];
  return daily && a && b ? b / a : null;
}

/** The rate from the instrument's quote currency to the account's. "needed": nothing to work it out from. */
function convert(quote: string, base: string, { currency, stopPrice, rate, daily }: SizeInput): Conversion | null | "needed" {
  if (quote === currency) return null;
  const known = (value: number, source: Conversion["source"]) => ({ from: quote, to: currency, rate: value, source });
  if (rate !== null) return known(Number(rate), "typed");
  // The loss is taken at the stop, so its price is the rate then.
  if (base === currency && stopPrice !== null) return known(1 / Number(stopPrice), "price");
  const today = dailyRate(quote, currency, daily);
  return today === null ? "needed" : known(today, "daily");
}

export function positionSize(input: SizeInput): { size: Size } | { problem: Problem } {
  const sized = parseSized(input.instrument);
  if (!sized) return { problem: "instrument" };

  const { entryPrice, stopPrice, balance, risk } = input;
  let distance: number;
  if (input.distance !== null) distance = clean(Number(input.distance) * (sized.pip ?? 1));
  else if (entryPrice !== null && stopPrice !== null) distance = clean(Math.abs(Number(entryPrice) - Number(stopPrice)));
  else return { problem: "stop" };
  if (distance === 0) return { problem: "stop_at_entry" };

  if (input.riskIn === "percent" && balance === null) return { problem: "balance" };
  if (risk === null) return { problem: "risk" };
  const asked = input.riskIn === "percent" ? (Number(balance) * Number(risk)) / 100 : Number(risk);
  if (balance !== null && asked > Number(balance)) return { problem: "too_much" };

  const conversion = convert(sized.quote, sized.base, input.distance === null ? input : { ...input, stopPrice: null });
  if (conversion === "needed") return { problem: "rate" };

  const perLot = isGold(sized) ? Number(input.ounces) : LOT_UNITS;
  const lossPerLot = distance * perLot * (conversion?.rate ?? 1);
  // A millionth of a step on top, so what comes to exactly 1.00 doesn't fall to 0.99.
  const lots = Math.floor((asked / lossPerLot) * 100 + 1e-6) / 100;
  return {
    size: {
      lots,
      units: clean(lots * perLot),
      distance,
      pips: sized.pip === null ? null : Number((distance / sized.pip).toFixed(1)),
      asked,
      atRisk: lots * lossPerLot,
      smallest: lossPerLot / 100,
      conversion,
    },
  };
}
