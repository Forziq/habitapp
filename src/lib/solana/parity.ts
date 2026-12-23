// Is everything over from the old journal? Its list of trades (Trades → Export CSV there) next to the
// trades here, one by one. A trade is found by its token and the signature of its first fill.
import { csvTable, parseDateTime } from "@/lib/trade-csv";
import { TIME_ZONE } from "@/lib/day";
import { toDecimal } from "./decimal";

export type OldTrade = {
  /** mint:signature of its first fill. */
  ref: string;
  token: string;
  openedAt: string;
  outcome: string | null;
  /** In SOL and euro, as decimal text. Null while undecided; euro also without a rate. */
  net: string | null;
  eur: string | null;
};
export type TradeFigures = Omit<OldTrade, "token">;

export class FiguresError extends Error {}

const COLUMNS = ["Token", "Mint", "Outcome", "Net P&L (SOL)", "Net P&L (EUR)", "Signatures"] as const;
const OPENED = /^Opened(?: \((.+)\))?$/;

export function readOldTrades(csv: string): OldTrade[] {
  const { headers, rows } = csvTable(csv);
  const opened = headers.find((header) => OPENED.test(header));
  const missing = COLUMNS.find((column) => !headers.includes(column));
  if (!opened || missing) throw new FiguresError(`That isn't the old journal's list of trades${missing ? `: it has no “${missing}” column` : ""}. Use Export CSV on its Trades page.`);
  const zone = OPENED.exec(opened)![1] ?? TIME_ZONE;
  return rows.map((row, i) => {
    const at = parseDateTime(row[opened], "ymd", zone);
    const [first] = row.Signatures.split(" ");
    if (!at || !first) throw new FiguresError(`Row ${i + 2} has no ${at ? "signature" : "time"}.`);
    return {
      ref: `${row.Mint}:${first}`,
      // A name that could be a formula has an apostrophe in front.
      token: row.Token.replace(/^'(?=[=+\-@])/, "") || row.Mint.slice(0, 4),
      openedAt: at.toISOString(),
      outcome: row.Outcome || null,
      net: row["Net P&L (SOL)"] || null,
      eur: row["Net P&L (EUR)"] || null,
    };
  });
}

export type Totals = { trades: number; open: number; wins: number; losses: number; net: string; eur: string; /** Percent of wins and losses, one decimal. */ winRate: string | null };
export type Difference = { token: string; openedAt: string; ref: string; what: string };
export type Comparison = { old: Totals; here: Totals; differences: Difference[] };

const sum = (values: (string | null)[]) => values.reduce((total, value) => total.plus(value ?? "0"), toDecimal(0));

function totals(trades: TradeFigures[]): Totals {
  const count = (outcome: string) => trades.filter((trade) => trade.outcome === outcome).length;
  const [wins, losses] = [count("win"), count("loss")];
  return {
    trades: trades.length,
    open: trades.filter((trade) => trade.outcome === null).length,
    wins,
    losses,
    net: sum(trades.map((trade) => trade.net)).toFixed(),
    eur: sum(trades.map((trade) => trade.eur)).toFixed(2),
    winRate: wins + losses === 0 ? null : toDecimal(wins).div(wins + losses).mul(100).toFixed(1),
  };
}

/** The same amount, or both without one. "0.10" is "0.1". */
const same = (a: string | null, b: string | null) => (a === null || b === null ? a === b : toDecimal(a).eq(b));
const shown = (value: string | null, unit: string) => (value === null ? "nothing" : `${toDecimal(value).toFixed()} ${unit}`);

export function compareTrades(old: OldTrade[], here: (TradeFigures & { token: string })[]): Comparison {
  const known = new Map(here.map((trade) => [trade.ref, trade]));
  const differences: Difference[] = [];
  const add = ({ token, openedAt, ref }: OldTrade, what: string) => differences.push({ token, openedAt, ref, what });
  for (const trade of old) {
    const match = known.get(trade.ref);
    known.delete(trade.ref);
    if (!match) {
      add(trade, "Only in the old journal");
      continue;
    }
    if (!same(trade.net, match.net)) add(trade, `${shown(trade.net, "SOL")} there, ${shown(match.net, "SOL")} here`);
    else if (trade.outcome !== match.outcome) add(trade, `${trade.outcome ?? "open"} there, ${match.outcome ?? "open"} here`);
    else if (!same(trade.eur, match.eur)) add(trade, `${shown(trade.eur, "euro")} there, ${shown(match.eur, "euro")} here`);
  }
  for (const trade of known.values()) add(trade, "Only here");
  return { old: totals(old), here: totals(here), differences: differences.sort((a, b) => a.openedAt.localeCompare(b.openedAt)) };
}
