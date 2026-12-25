// The position size calculator for the app and for Claude: the sums are in lib/position-size.ts.
import { z } from "zod";
import { ACCOUNT_CURRENCIES, positionSize, PROBLEMS, type DailyRates, type PositionSizing } from "@/lib/position-size";
import { minorToDecimal, type TradingMode } from "@/lib/trading";
import { accountBalances, type AccountBalance } from "./balances";
import { invalid, notFound } from "./errors";
import { ratesNow, storedRates } from "./fx-rates";
import { stopEffect } from "./practice";
import { currentPositionSizing, currentTradingMode } from "./settings";
import { price } from "./trading-shared";
import { id } from "./validation";

export const sizeInput = z.strictObject({
  instrument: z.string().trim().min(1).max(40).describe("A currency pair or gold: EURUSD, GBPJPY, XAUUSD."),
  entryPrice: price("Entry price").optional().describe("A decimal, as text."),
  stopPrice: price("Stop").optional(),
  distance: price("Distance").optional().describe("In place of the two prices: pips for a pair, money an ounce for gold (5 is $5)."),
  balance: price("Balance").optional().describe("A balance to use in place of an account's."),
  accountId: id.optional().describe("The forex account to size for, from get_prop_status: its balance now is used. Default: the one he trades, practice in Paper mode and real in Live. Without one, the balance he last typed."),
  currency: z.enum(ACCOUNT_CURRENCIES).optional().describe("The currency of balance. Default: the account's, or the one he last used."),
  riskPercent: price("Risk").optional().describe("Percent of the balance, e.g. 1 or 0.5. Default: what he last used."),
  riskAmount: price("Risk").optional().describe("Or an amount in the account's currency."),
  rate: price("Rate").optional().describe("What one unit of the quote currency is worth in the account's, in place of the daily rate."),
  ouncesPerLot: price("Ounces").optional().describe("Gold only. Default: his broker's, usually 100."),
});

export function sizePosition(input: z.output<typeof sizeInput>) {
  const { riskPercent, riskAmount } = input;
  if (riskPercent && riskAmount) throw invalid("Give riskPercent or riskAmount, not both.");
  const saved = currentPositionSizing();
  const account = accountFor(input);
  const currency = account?.currency ?? input.currency ?? saved.currency;
  // A balance or an amount typed for a euro account says nothing about a dollar one.
  const same = currency === saved.currency;
  const risk = riskPercent
    ? { riskIn: "percent" as const, risk: riskPercent }
    : riskAmount
      ? { riskIn: "amount" as const, risk: riskAmount }
      : { riskIn: saved.riskIn, risk: saved.riskIn === "percent" || same ? saved.risk : null };
  const daily = storedRates();
  const result = positionSize({
    instrument: input.instrument,
    entryPrice: input.entryPrice ?? null,
    stopPrice: input.stopPrice ?? null,
    distance: input.distance ?? null,
    balance: account ? minorToDecimal(account.balance, account.currency) : (input.balance ?? (same ? saved.balance : null)),
    currency,
    ...risk,
    ounces: input.ouncesPerLot ?? saved.ounces,
    rate: input.rate ?? null,
    daily,
  });
  if ("problem" in result) throw invalid(PROBLEMS[result.problem]);
  const { lots, units, distance, pips, asked, atRisk, smallest, conversion } = result.size;
  const cents = (amount: number) => Math.round(amount * 100) / 100;
  return {
    lots,
    units,
    currency,
    account: account && { id: account.accountId, name: account.name, balance: minorToDecimal(account.balance, account.currency) },
    riskAsked: cents(asked),
    riskTaken: cents(atRisk),
    smallestRisk: cents(smallest),
    distance,
    pips,
    practice: practiceEffect(atRisk, currency),
    conversion: conversion && { ...conversion, date: conversion.source === "daily" ? daily!.date : null },
  };
}

const forexAccounts = (mode: TradingMode) => accountBalances(mode).filter(({ source }) => source === "forex");

/** The account the size is for: the one asked for, else the one he trades. None when a balance or another currency was given. */
function accountFor({ accountId, balance, currency }: z.output<typeof sizeInput>): AccountBalance | null {
  if (accountId !== undefined) {
    if (balance) throw invalid("Give accountId or balance, not both.");
    const found = [...forexAccounts("paper"), ...forexAccounts("live")].find((account) => account.accountId === accountId);
    if (!found) throw notFound("That isn't a forex account with a balance to go by.");
    if (currency && currency !== found.currency) throw invalid(`That account is in ${found.currency}.`);
    return found;
  }
  if (balance) return null;
  const [current] = forexAccounts(currentTradingMode());
  return current && (!currency || currency === current.currency) ? current : null;
}

/** What losing this much would do to the forex practice account he plays now, while he's in Paper mode. */
function practiceEffect(atRisk: number, currency: string) {
  const stop = currentTradingMode() === "paper" ? stopEffect(Math.round(atRisk * 100), currency, "forex") : null;
  return stop && { account: stop.account, effect: { ...stop.effect, left: stop.effect.left / 100 } };
}

export type SizingStart = { saved: PositionSizing; daily: DailyRates | null; /** The forex accounts and what they hold now, the ones he trades first. */ accounts: AccountBalance[] };

/** What the calculator in the app opens with. */
export async function sizingStart(): Promise<SizingStart> {
  return { saved: currentPositionSizing(), daily: await ratesNow(), accounts: [...forexAccounts("paper"), ...forexAccounts("live")] };
}
