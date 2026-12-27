import { CircleDashed, Scale, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/components/Badge";
import { useCalm } from "@/components/Calm";
import { Ring } from "@/components/Ring";
import { BIAS_LABELS, formatPnl, formatR, shortR, SOL_CURRENCY, solFigure, type StatGroup, type StatLine } from "@/lib/trading";
import { dayRulesWords, sizeNoteWords, winRange, type DayRules, type RecentForm, type SizeNote } from "@/lib/trading-calm";
import type { SessionView, TradeRow } from "@/server/services/trading";

export const toneOf = (value: number) => (value < 0 ? "text-down" : value > 0 ? "text-up-text" : "text-ink-2");

type PnlProps = {
  minor: number | null;
  currency: string;
  open?: boolean;
  /** Where the page says it is in SOL: three decimals and no word. */
  short?: boolean;
  /** The same result in R, for when money is hidden. */
  r?: number | null;
  /** Of several trades: up or down, not won or lost. */
  sum?: boolean;
  /** Money whatever the setting, where the page is there to check it. */
  always?: boolean;
  className?: string;
};

/** A signed result, in its colour as well. While money is hidden it's in R, or only a word, and until the wrap-up there's nothing. A closed trade can have no P&L, e.g. a backtest. */
export function Pnl({ minor, currency, open = true, short, r = null, sum, always, className = "" }: PnlProps) {
  const { hidden, locked } = useCalm();
  if (minor === null) return <span className={`text-ink-2 ${className}`}>{open ? "Open" : "No P&L"}</span>;
  if (locked) return null;
  if (hidden && !always) {
    if (r !== null) return <span className={`mono whitespace-nowrap font-medium ${toneOf(r)} ${className}`}>{shortR(r)}</span>;
    return <span className={`whitespace-nowrap font-medium ${toneOf(minor)} ${className}`}>{minor === 0 ? "Even" : sum ? (minor > 0 ? "Up" : "Down") : minor > 0 ? "Won" : "Lost"}</span>;
  }
  const text = short && currency === SOL_CURRENCY ? <>{solFigure(minor)}<span className="sr-only"> SOL</span></> : formatPnl(minor, currency);
  return <span className={`mono whitespace-nowrap font-medium ${toneOf(minor)} ${className}`}>{text}</span>;
}

export function RValue({ r }: { r: number | null }) {
  return <span className="mono">{r === null ? "–" : formatR(r)}</span>;
}

type Netted = Pick<TradeRow, "kind" | "netMinor" | "currency" | "r">;

/** What the trades came to: the real ones if there are any, otherwise paper. Backtests never count. The largest currency first. */
export function netOf(trades: Netted[]): { sums: { currency: string; minor: number }[]; r: number | null; won: number; paper: boolean } {
  const live = trades.filter((trade) => trade.kind === "live");
  const counted = live.length > 0 ? live : trades.filter((trade) => trade.kind === "paper");
  const byCurrency = new Map<string, number>();
  for (const { currency, netMinor } of counted) if (netMinor !== null) byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + netMinor);
  const rs = counted.flatMap((trade) => (trade.r === null ? [] : [trade.r]));
  return {
    sums: [...byCurrency].map(([currency, minor]) => ({ currency, minor })).sort((a, b) => Math.abs(b.minor) - Math.abs(a.minor)),
    r: rs.length > 0 ? rs.reduce((sum, r) => sum + r, 0) : null,
    won: counted.filter((trade) => (trade.netMinor ?? 0) > 0).length,
    paper: live.length === 0 && counted.length > 0,
  };
}

/** The one big number of a trading page. */
export function NetFigure({ minor, currency, r, sum, className = "" }: Pick<PnlProps, "currency" | "r" | "sum" | "className"> & { minor: number }) {
  const { length } = formatPnl(minor, currency);
  // An amount in SOL is the longest, and has to fit the narrow column beside a trade's screenshots.
  const size = `${length > 9 ? "text-[2.25rem]" : "text-[3.25rem]"} ${length > 10 ? "desk:text-[2.5rem]" : "desk:text-[3.5rem]"}`;
  return <Pnl minor={minor} currency={currency} r={r} sum={sum} className={`block ${size} leading-tight tracking-[-0.03em] ${className}`} />;
}

/** A term and its value, for the facts of a trade or plan. read: Claude read it from a screenshot. */
export function Fact({ label, read, className = "", children }: { label: string; read?: boolean; className?: string; children: ReactNode }) {
  return (
    <div className={`flex min-w-0 flex-col items-start gap-0.5 ${className}`}>
      <dt className="eyebrow text-[0.6875rem]! text-ink-2!">{label}</dt>
      <dd className="font-medium wrap-anywhere">
        {children}
        {read && <span className="mt-1 block"><Badge tone="accent">From screenshot</Badge></span>}
      </dd>
    </div>
  );
}

/** What a day came to, big, with its R and the trades won. */
export function DayNet({ trades, children }: { trades: Netted[]; children?: ReactNode }) {
  const { hidden, locked } = useCalm();
  const { sums, r, won, paper } = netOf(trades);
  if (sums.length === 0 || locked) return null;
  const [main, ...others] = sums;
  return (
    <div>
      <NetFigure {...main} r={r} sum />
      <p className="mt-1 text-sm text-ink-2">
        {!hidden && others.map((sum) => <span key={sum.currency}><Pnl {...sum} /> · </span>)}
        {paper ? "paper" : "net after fees"}
        {r !== null && !hidden && <> · <span className="mono">{shortR(r)}</span></>}
        {children ?? <> · {won} won</>}
      </p>
    </div>
  );
}

/** "Long · mood 4 of 5" */
export function sessionLine(session: SessionView): string {
  return [session.bias && `Bias ${BIAS_LABELS[session.bias].toLowerCase()}`, session.mood && `mood ${session.mood} of 5`].filter(Boolean).join(" · ");
}

/** Something was saved before trading: words, a mood, a bias or a chart. */
export const isPlanned = ({ plan, mood, bias, screenshots }: SessionView) => plan !== null || mood !== null || bias !== null || screenshots.length > 0;

/** "2 of 3 trades", or how far past the maximum. */
export function TradeCount({ trades, maxTrades }: Pick<SessionView, "trades" | "maxTrades">) {
  const n = (value: number) => <span className="mono">{value}</span>;
  if (maxTrades === null) return <>{n(trades)} {trades === 1 ? "trade" : "trades"}</>;
  return trades > maxTrades ? <>{n(trades)} trades, maximum {n(maxTrades)}</> : <>{n(trades)} of {n(maxTrades)} trades</>;
}

export function OverBadge({ trades, maxTrades }: Pick<SessionView, "trades" | "maxTrades">) {
  if (maxTrades === null || trades <= maxTrades) return null;
  return <Badge tone="warn"><TriangleAlert aria-hidden strokeWidth={2} className="size-3.5" />{trades - maxTrades} over</Badge>;
}

/** A small line for what stays out of the figures or the chart. */
export function LeftOut({ children, onClick }: { children: ReactNode; onClick?: () => void }) {
  const inside = <><CircleDashed aria-hidden strokeWidth={1.8} className="size-4 shrink-0" /><span>{children}</span></>;
  return onClick ? <button type="button" aria-haspopup="dialog" onClick={onClick} className="text-small -my-2.5 flex min-h-11 items-center gap-2 text-left">{inside}</button> : <p className="text-small flex items-center gap-2 text-ink-2">{inside}</p>;
}

/** Two or three figures side by side under a line. */
export function Rates({ rates }: { rates: { label: string; note?: string; figure: ReactNode }[] }) {
  return (
    <dl className="grid auto-cols-fr grid-flow-col border-t border-line pt-3">
      {rates.map((rate) => (
        <div key={rate.label} className="flex min-w-0 flex-col gap-0.5 border-l border-line pl-3 first:border-l-0 first:pl-0">
          <dt className="text-xs text-ink-2">{rate.label}</dt>
          <dd className="mono text-lg font-medium leading-6">{rate.figure}</dd>
          {rate.note && <dd className="mono text-[0.71875rem] leading-4 text-ink-2">{rate.note}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** The likely range of a win rate, or the rate itself. */
export function useWinRate({ wins, losses, winRate }: Pick<StatLine, "wins" | "losses" | "winRate">): string {
  const range = useCalm().calm.rateRange ? winRange(wins, losses) : null;
  return range ? `${Math.round(range.low * 100)}–${Math.round(range.high * 100)}%` : percent(winRate);
}

/** Of a period's trades: how many kept every rule marked on them, of those with one marked. */
export function rulesOf(byRules: StatGroup[]): { kept: number; marked: number } {
  const count = (key: string) => byRules.find((one) => one.key === key)?.trades ?? 0;
  return { kept: count("kept"), marked: count("kept") + count("broken") };
}

export const percent = (rate: number | null) => (rate === null ? "–" : `${Math.round(rate * 100)}%`);

/** In place of rates, until there are enough trades for them. */
export function TooFew({ trades }: { trades: number }) {
  const { ratesFrom } = useCalm().calm;
  return (
    <div className="flex items-center gap-4">
      <Ring node part={trades / ratesFrom} label={`${trades} of ${ratesFrom} trades`} className="size-16">
        <span className="mono text-[0.9375rem] font-medium">{trades}/{ratesFrom}</span>
      </Ring>
      <div>
        <h3 className="font-semibold">Not enough trades yet</h3>
        <p className="text-small text-ink-2">Rates start at <span className="mono">{ratesFrom}</span></p>
      </div>
    </div>
  );
}

const LEAD_SIZE = "leading-none tracking-[-0.04em]";

/**
 * What a day or a period came to, the way Settings → Trading wants it: the rules kept, R or money first. It falls
 * back on the next one when there's nothing to say, e.g. no rule marked. The other figures are for the line under it.
 */
export function Lead({ kept, marked, r: result, sum, none, className = "text-[3.75rem] desk:text-[3.25rem]" }: {
  /** Trades that kept every rule marked on them, and trades with a rule marked. */
  kept: number;
  marked: number;
  r: number | null;
  sum: { minor: number; currency: string } | undefined;
  none: ReactNode;
  className?: string;
}) {
  const { calm: { lead }, locked } = useCalm();
  const r = locked ? null : result;
  const long = (text: string) => (text.length > 8 ? className.replace("text-[3.75rem]", "text-[2.75rem]") : className);
  if (lead === "money" && sum?.currency === SOL_CURRENCY) {
    return <p className={`mono whitespace-nowrap font-medium ${LEAD_SIZE} ${long(`${solFigure(sum.minor)}  `)} ${toneOf(sum.minor)}`}>{solFigure(sum.minor)}<span className="ml-2 text-[1.375rem] tracking-normal text-ink-2">SOL</span></p>;
  }
  if (lead === "money") return sum ? <Pnl {...sum} className={`block ${LEAD_SIZE} ${long(formatPnl(sum.minor, sum.currency))}`} /> : none;
  const rules = marked > 0 && (
    <p className={`mono whitespace-nowrap font-medium ${LEAD_SIZE} ${className}`}>
      {kept}<span className="ml-2 font-sans text-[1.125rem] tracking-normal text-ink-2">of <span className="mono">{marked}</span> kept the rules</span>
    </p>
  );
  const inR = r !== null && <p className={`mono whitespace-nowrap font-medium ${LEAD_SIZE} ${className} ${toneOf(r)}`}>{shortR(r)}</p>;
  return (lead === "rules" ? rules || inR : inR || rules) || none;
}

/** Which figure Lead shows, so the line under it doesn't repeat it. */
export function useLead({ marked, r }: { marked: number; r: number | null }): "money" | "rules" | "r" | null {
  const { calm: { lead }, locked } = useCalm();
  if (lead === "money") return "money";
  const has = { rules: marked > 0, r: r !== null && !locked };
  return lead === "rules" ? (has.rules ? "rules" : has.r ? "r" : null) : has.r ? "r" : has.rules ? "rules" : null;
}

/** What a day's rules say beside its number of trades, which has the maximum already. */
export function rulesLeft(rules: DayRules | null, said: { broken?: boolean } = {}): string | null {
  if (!rules) return null;
  const rest = { ...rules, over: 0, ...(said.broken && { broken: 0 }) };
  return rest.broken + rest.unchecked > 0 ? dayRulesWords({ ...rest, verdict: "unchecked" }) : null;
}

/** A trade that risks more than usual. How the one before it ended is a result, so it waits for the wrap-up. */
export function SizeLine({ note: said, name }: { note: SizeNote; name?: string }) {
  const note = useCalm().locked ? { ...said, after: null } : said;
  return <p className="flex items-start gap-2 text-sm"><TriangleAlert aria-hidden strokeWidth={1.8} className="mt-px size-4.5 shrink-0 text-warn" /><span>{name ? `${name} ${sizeNoteWords(note).replace("Risks", "risks")}` : sizeNoteWords(note)}</span></p>;
}

/** A losing run beside the one that is normal at his win rate. */
export function RunLine({ run }: { run: RecentForm["run"] }) {
  if (!run) return null;
  const { losses, normal } = run;
  return (
    <p className="text-small flex items-start gap-2 text-ink-2">
      <Scale aria-hidden strokeWidth={1.8} className="mt-0.5 size-4 shrink-0" />
      <span>
        <span className="mono">{losses}</span> losses in a row.{" "}
        {normal === null ? "Too few trades to say if that’s unusual." : losses <= normal ? <>Up to <span className="mono">{normal}</span> is normal in <span className="mono">50</span> trades at your win rate.</> : <>Longer than the <span className="mono">{normal}</span> to expect in <span className="mono">50</span> trades at your win rate.</>}
      </span>
    </p>
  );
}
