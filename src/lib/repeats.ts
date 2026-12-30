// Payments that come back every month, found among the expenses written down, to suggest as subscriptions.
import { daysBetween } from "./day";
import { renewalAfter } from "./money";

export type Payment = { name: string; amountMinor: number; currency: string; date: string; listId: number };
/** What a payment is known by: a name can stand for two of them, at two prices. */
export type PaymentKind = Pick<Payment, "name" | "amountMinor" | "currency">;
export type Repeat = Payment & {
  /** How many times in a row. date is the last one. */
  times: number;
  nextRenewal: string;
};

const TIMES = 3;
/** A month, give or take what a weekend or a bank holiday moves it by. */
const MONTH = { least: 25, most: 35 };
/** After this many days without it, it has stopped. */
const STOPPED = 62;
/** Prices this close are the same payment. */
const NEARLY = 0.1;

const nameKey = (name: string) => name.trim().toLowerCase();
const near = (one: number, other: number) => Math.abs(one - other) <= Math.max(one, other) * NEARLY;
export const samePayment = (one: PaymentKind, other: PaymentKind) => nameKey(one.name) === nameKey(other.name) && one.currency === other.currency && near(one.amountMinor, other.amountMinor);

/** The day of the month most of them were on, and the latest of those there are as many of. */
function usualDay(dates: string[]): number {
  const days = dates.map((date) => Number(date.slice(8)));
  const count = (day: number) => days.filter((other) => other === day).length;
  return days.reduce((best, day) => (count(day) > count(best) ? day : best));
}

/** The same name, currency and nearly the same amount, about a month apart and nothing in between, three times or more. The dearest first. */
export function repeatingPayments(payments: Payment[], today: string): Repeat[] {
  const left = payments.filter((payment) => payment.name.trim() !== "").sort((a, b) => b.date.localeCompare(a.date));
  const found: Repeat[] = [];
  while (left.length > 0) {
    const last = left[0];
    const same = left.filter((payment) => samePayment(payment, last));
    for (const payment of same) left.splice(left.indexOf(payment), 1);
    const apart = same.slice(1).map(({ date }, index) => daysBetween(date, same[index].date));
    const broken = apart.findIndex((days) => days < MONTH.least || days > MONTH.most);
    const times = broken === -1 ? same.length : broken + 1;
    if (times < TIMES || daysBetween(last.date, today) > STOPPED) continue;
    const day = usualDay(same.slice(0, times).map(({ date }) => date));
    // Its last payment is in Money already: only one after it is still to be added.
    let nextRenewal = renewalAfter(last.date, "monthly", day);
    while (nextRenewal < today) nextRenewal = renewalAfter(nextRenewal, "monthly", day);
    found.push({ ...last, name: last.name.trim(), times, nextRenewal });
  }
  return found.sort((a, b) => b.amountMinor - a.amountMinor);
}
