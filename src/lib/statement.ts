// A bank statement as a CSV file: which column holds what, and what each row was. Revolut's export
// (its "Excel" choice) is known in full; other banks' are read by the usual names of their columns.
import { addDays, dublinParts, TIME_ZONE } from "./day";
import { CURRENCIES, HOME_CURRENCY, MAX_AMOUNT_MINOR, type Currency, type MoneyKind } from "./money";
import { csvTable, parseDateTime, type DateOrder } from "./trade-csv";
import { parseMoney } from "./trading";

/** Why a row isn't offered as an entry. */
export type LeftOut = "own" | "unfinished" | "zero" | "currency";

export type StatementRow = {
  /** As in a spreadsheet: the header is row 1. */
  row: number;
  date: string;
  kind: MoneyKind;
  amountMinor: number;
  currency: string;
  note: string;
  /** The money list a column names, in a table Claude made. */
  list: string | null;
  /** The same for what an expense was for. */
  category: string | null;
  /** From a Profit column. null: it says nothing. */
  profit: boolean | null;
  leftOut: LeftOut | null;
};
export type StatementProblem = { row: number; error: string };
export type Statement = { rows: StatementRow[]; problems: StatementProblem[] };

export class StatementError extends Error {}

/** Names of columns, the best one first. Compared without capitals, spaces around them or a currency in brackets. */
const COLUMNS = {
  date: ["started date", "transaction date", "posted transactions date", "date", "booking date", "posting date", "posted date", "completed date", "value date"],
  note: ["description", "details", "narrative", "merchant", "payee", "partner name", "name", "transaction details", "description1", "reference"],
  amount: ["amount", "transaction amount", "value"],
  out: ["debit", "debit amount", "paid out", "money out", "withdrawals"],
  in: ["credit", "credit amount", "paid in", "money in", "lodgements"],
  fee: ["fee"],
  currency: ["currency", "posted currency", "transaction currency"],
  state: ["state", "status"],
  type: ["type", "transaction type"],
  product: ["product"],
  list: ["list"],
  category: ["category"],
  profit: ["profit", "counts as profit"],
} as const;
type Column = keyof typeof COLUMNS;

const plain = (name: string) => name.toLowerCase().replace(/\s*\(.*\)\s*$/, "").trim();

function findColumns(headers: string[]): Partial<Record<Column, string>> {
  const byName = new Map(headers.toReversed().map((header) => [plain(header), header]));
  return Object.fromEntries(
    Object.entries(COLUMNS).flatMap(([column, names]) => {
      const found = names.find((name) => byName.has(name));
      return found ? [[column, byName.get(found)!]] : [];
    }),
  );
}

/** "yes", "true" or "1", and their opposites. Anything else says nothing, such as an amount a bank calls profit. */
const yesOrNo = (text: string): boolean | null => (/^(yes|true|1)$/i.test(text.trim()) ? true : /^(no|false|0)$/i.test(text.trim()) ? false : null);

/** Day first, as banks here write it, unless a date in the file can only be month first. */
function dateOrder(dates: string[]): DateOrder {
  const readable = (order: DateOrder) => dates.filter((date) => parseDateTime(date, order, TIME_ZONE)).length;
  return readable("mdy") > readable("dmy") ? "mdy" : "dmy";
}

/** The app day of a payment. A date without a time (some banks write midnight) is that day. */
function dayOf(raw: string, order: DateOrder, dayEndHour: number): string | null {
  const at = parseDateTime(raw, order, TIME_ZONE);
  if (!at) return null;
  const { date, hour, minute } = dublinParts(at);
  const timed = /\d:\d\d/.test(raw) && !(hour === 0 && minute === 0);
  return timed && hour < dayEndHour ? addDays(date, -1) : date;
}

/** Money between Egor's own accounts, by Revolut's types and wording. */
function isOwn(type: string, product: string, note: string): boolean {
  if (type === "exchange") return true;
  if (product !== "" && product !== "current") return true;
  if (type === "topup" && /top-?\s?up/i.test(note)) return true;
  return /^(to|from) (pocket\b|[a-z]{3} (pocket|savings|vault)|.*\b(savings|vault)\b)|^pocket withdrawal|^exchanged to|^balance migration/i.test(note);
}

const UNFINISHED = /^(reverted|declined|failed|pending|cancell?ed)$/;

/** Reads a statement. dayEndHour: payments before it belong to the day before, like everything in the app. */
export function readStatement(text: string, dayEndHour: number): Statement {
  if (text.startsWith("%PDF")) throw new StatementError("That’s a PDF. Export it as Excel or CSV instead, or give the PDF to Claude.");
  if (text.startsWith("PK\u0003\u0004")) throw new StatementError("That’s an Excel workbook. Save it as CSV first, or give it to Claude.");
  const { headers, rows: cells } = csvTable(text);
  const column = findColumns(headers);
  if (cells.length === 0 || !column.date || !(column.amount || column.out || column.in)) {
    throw new StatementError("That doesn’t look like a bank statement. It needs a CSV with a date and an amount in each row.");
  }
  // A bracket in the amount's name can say the currency: "Amount (EUR)".
  const named = CURRENCIES.find((currency) => (column.amount ?? column.out ?? column.in)!.includes(`(${currency})`));
  const order = dateOrder(cells.map((row) => row[column.date!]));
  const rows: StatementRow[] = [];
  const problems: StatementProblem[] = [];

  cells.forEach((cell, index) => {
    const row = index + 2;
    const get = (name: Column) => (column[name] ? cell[column[name]] : "");
    const date = dayOf(get("date"), order, dayEndHour);
    if (!date) return void problems.push({ row, error: "The date can’t be read." });
    const minor = signedAmount(get);
    if (minor === null || Math.abs(minor) > MAX_AMOUNT_MINOR) return void problems.push({ row, error: "The amount can’t be read." });

    const currency = get("currency").toUpperCase() || named || HOME_CURRENCY;
    const note = get("note").replace(/\s+/g, " ").slice(0, 200).trim();
    const type = get("type").toLowerCase().replace(/[^a-z]/g, "");
    let leftOut: LeftOut | null = null;
    if (!CURRENCIES.includes(currency as Currency)) leftOut = "currency";
    else if (minor === 0) leftOut = "zero";
    else if (UNFINISHED.test(get("state").toLowerCase())) leftOut = "unfinished";
    else if (isOwn(type, get("product").toLowerCase(), note)) leftOut = "own";
    rows.push({ row, date, kind: minor > 0 ? "income" : "expense", amountMinor: Math.abs(minor), currency, note, list: get("list") || null, category: get("category") || null, profit: yesOrNo(get("profit")), leftOut });
  });
  return { rows, problems };
}

/** What a row did to the balance, fee included, or null when it can't be read. */
function signedAmount(get: (name: Column) => string): number | null {
  const fee = get("fee") === "" ? 0 : parseMoney(get("fee"));
  if (fee === null) return null;
  if (get("amount") !== "") {
    const amount = parseMoney(get("amount"));
    return amount === null ? null : amount - fee;
  }
  // Two columns: one of them is filled in.
  const [out, into] = [get("out"), get("in")].map((text) => (text === "" ? 0 : parseMoney(text)));
  if (out === null || into === null || (get("out") === "" && get("in") === "")) return null;
  return Math.abs(into) - Math.abs(out) - fee;
}
