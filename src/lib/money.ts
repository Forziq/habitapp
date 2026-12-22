// Money (§9): amounts in minor units, how they are written, and when a subscription renews next.
import type { Tone } from "./classes";
import { addDays } from "./day";

export const MONEY_KINDS = ["expense", "income"] as const;
export type MoneyKind = (typeof MONEY_KINDS)[number];
export const MONEY_KIND_LABELS: Record<MoneyKind, string> = { expense: "Spent", income: "Came in" };

/** What an expense was for. Money that came in has none. */
export const CATEGORIES = ["groceries", "eating_out", "shopping", "transport", "subscriptions", "health", "fun", "other"] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_LABELS: Record<Category, string> = {
  groceries: "Groceries",
  eating_out: "Eating out",
  shopping: "Shopping",
  transport: "Transport",
  subscriptions: "Subscriptions",
  health: "Health",
  fun: "Fun",
  other: "Other",
};
/** The usual four keep a colour each. The rest share the grey and have their icon. */
export const CATEGORY_TONES: Record<Category, Tone> = {
  groceries: "cobalt",
  eating_out: "violet",
  shopping: "berry",
  transport: "lagoon",
  subscriptions: "slate",
  health: "slate",
  fun: "slate",
  other: "slate",
};
export const CATEGORY_HELP =
  "groceries: supermarkets and food to cook. eating_out: cafés, restaurants, takeaways, pubs, a shop's lunch. shopping: clothes, things for the house, gifts, electronics. transport: buses, trains, taxis, fuel. subscriptions: what renews by itself. health: pharmacy, doctor, gym by the visit. fun: cinema, concerts, games, trips. other: known, but none of these.";

/** All with two decimals. The first is the default. */
export const CURRENCIES = ["EUR", "USD", "GBP"] as const;
export type Currency = (typeof CURRENCIES)[number];
export const HOME_CURRENCY: Currency = "EUR";

export const CADENCES = ["weekly", "monthly", "quarterly", "yearly"] as const;
export type Cadence = (typeof CADENCES)[number];
export const CADENCE_LABELS: Record<Cadence, string> = { weekly: "Every week", monthly: "Every month", quarterly: "Every 3 months", yearly: "Every year" };

const MONTHS_ON: Record<Exclude<Cadence, "weekly">, number> = { monthly: 1, quarterly: 3, yearly: 12 };

/** €99,999,999.99: far above anything real, and safe to add up. */
export const MAX_AMOUNT_MINOR = 9_999_999_999;

export function currencySymbol(currency: string): string {
  return formatMoney(0, currency).replace(/[\d.,\s]/g, "");
}

/** "€23.40", "−€5.00". */
export function formatMoney(minor: number, currency: string): string {
  const amount = new Intl.NumberFormat("en-GB", { style: "currency", currency, currencyDisplay: "narrowSymbol" }).format(Math.abs(minor) / 100);
  return `${minor < 0 ? "−" : ""}${amount}`;
}

/** "€23.40" for what was spent, "+€320.00" for what came in. */
export function formatEntry(kind: MoneyKind, minor: number, currency: string): string {
  return `${kind === "income" ? "+" : ""}${formatMoney(minor, currency)}`;
}

/** Splits "€412.35" into "€412" and ".35", so a big figure can keep its cents small. */
export function splitCents(amount: string): [whole: string, cents: string] {
  const point = amount.lastIndexOf(".");
  return point === -1 ? [amount, ""] : [amount.slice(0, point), amount.slice(point)];
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isMonth(value: string | undefined): value is string {
  return value !== undefined && MONTH_RE.test(value);
}

/** "2026-12" and -1: "2026-11". */
export function addMonths(month: string, count: number): string {
  const [year, number] = month.split("-").map(Number);
  const months = year * 12 + number - 1 + count;
  return `${String(Math.floor(months / 12)).padStart(4, "0")}-${String((months % 12) + 1).padStart(2, "0")}`;
}

export function monthRange(month: string): { from: string; to: string } {
  return { from: `${month}-01`, to: addDays(`${addMonths(month, 1)}-01`, -1) };
}

/**
 * The renewal after `date`. `anchorDay` is the day of the month Egor entered, so one on the 31st
 * goes to 28 February and back to 31 March.
 */
export function renewalAfter(date: string, cadence: Cadence, anchorDay: number): string {
  if (cadence === "weekly") return addDays(date, 7);
  const month = addMonths(date.slice(0, 7), MONTHS_ON[cadence]);
  const lastDay = Number(monthRange(month).to.slice(8));
  return `${month}-${String(Math.min(anchorDay, lastDay)).padStart(2, "0")}`;
}

/** The currency a total is given in when there are several: euro if any of it is, else the largest. */
export function mainCurrency(sums: { currency: string; expense: number; income: number }[]): string {
  if (sums.length === 0 || sums.some((sum) => sum.currency === HOME_CURRENCY)) return HOME_CURRENCY;
  return [...sums].sort((a, b) => b.expense + b.income - (a.expense + a.income))[0].currency;
}

const PER_YEAR: Record<Cadence, number> = { weekly: 52, monthly: 12, quarterly: 4, yearly: 1 };

/** What a subscription comes to in an average month. */
export function monthlyMinor(amountMinor: number, cadence: Cadence): number {
  return (amountMinor * PER_YEAR[cadence]) / 12;
}
