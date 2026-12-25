"use client";

import { CalendarSearch, CloudOff, Loader, RefreshCw, Tags, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/Button";
import { MoneyToggle, useCalm } from "@/components/Calm";
import { Field, FieldError } from "@/components/Field";
import { Menu, type MenuItem } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { SegmentedControl } from "@/components/SegmentedControl";
import { useToast } from "@/components/Toast";
import { useNow } from "@/components/useClock";
import { useWalletSync } from "@/components/useWalletSync";
import { monthName, timeAgo } from "@/lib/dates";
import { formatPnl, journalPath, SIDE_LABELS, SOL_CURRENCY, solFigure, toMinor } from "@/lib/trading";
import { dayRules } from "@/lib/trading-calm";
import { saveWallet, syncWallet } from "@/server/actions/solana";
import type { SolanaJournalData, StatsRange } from "@/server/queries";
import type { SolanaStatus } from "@/server/services/solana-sync";
import { Breakdowns } from "../Breakdowns";
import { DayThreadChart, NetThread } from "../charts/Threads";
import { CoachPanel } from "../CoachPanel";
import { Heads } from "../DayResult";
import { Days, OpenDaySheet } from "../Days";
import { FilterButton, FilterLine, type FilterGroup } from "../FilterBar";
import { ShotStack } from "../Screenshots";
import { SessionSheet } from "../SessionSheet";
import { isPlanned, Lead, LeftOut, netOf, OverBadge, Pnl, Rates, rulesLeft, rulesOf, TooFew, TradeCount, useLead, useWinRate } from "../shared";
import { SideDoor } from "../SideDoor";
import { FoldedTotals, LastTrades, useFold } from "../Totals";
import { OpenPositions } from "./OpenPositions";

const PATH = journalPath("solana");
const DEFAULT_RANGE: StatsRange = "month";
const HERO = "glass side-wash overflow-hidden rounded-hero";

/** The chain: the wallet's trades as one thread with today under it, the coach, what is still open, where the result comes from, and the days. */
export function SolanaJournal(props: SolanaJournalData) {
  const { today, month, range, tag, current, open, stats, lists, wallet } = props;
  const router = useRouter();
  const now = useNow(props.now);
  const [finding, setFinding] = useState(false);
  const { busy, percent: done, sync } = useWalletSync(wallet);
  const { calm, hidden } = useCalm();
  const { overall, curve } = stats.stats;
  const rules = rulesOf(stats.stats.byRules);
  const lead = useLead({ marked: rules.marked, r: overall.totalR });
  const winRate = useWinRate(overall);
  const { folded, open: openTotals } = useFold(current);
  const thisMonth = today.slice(0, 7);

  /** What the address holds, apart from the filter. */
  const place = { ...(month !== thisMonth && { month }), ...(range !== DEFAULT_RANGE && { days: range }) };
  function go(change: { month?: string; days?: string }) {
    const next = { ...place, ...(tag && { tag }), ...change };
    const query = new URLSearchParams(Object.entries(next).filter(([key, value]) => value !== (key === "month" ? thisMonth : key === "days" ? DEFAULT_RANGE : ""))).toString();
    router.replace(query ? `${PATH}?${query}` : PATH, { scroll: false });
  }

  const more: MenuItem[] = [
    { label: "Tags and rules", icon: Tags, onSelect: () => router.push("/track/trading/lists?side=solana") },
    { label: "Open another day", icon: CalendarSearch, onSelect: () => setFinding(true) },
    { label: "Wallet settings", icon: Wallet, onSelect: () => router.push("/settings/solana") },
  ];
  const page = (children: ReactNode, state?: ReactNode) => (
    <div className="flex flex-col gap-5.5 desk:gap-6">
      <PageHeader
        title={SIDE_LABELS.solana}
        back={{ href: "/track", label: "Track" }}
        backOnPhoneOnly
        beside={state && <span className="flex min-h-11 items-center gap-2.5 desk:hidden">{state}</span>}
        actions={<><SideDoor to="futures_forex" /><Menu label="More" items={more} /></>}
        desktopActions={<>{state}<SideDoor to="futures_forex" /><Menu label="More" items={more} /></>}
      />
      {children}
      <OpenDaySheet open={finding} side="solana" today={today} onClose={() => setFinding(false)} />
    </div>
  );

  if (!wallet.wallet) return page(<NoWallet />);

  const syncing = done !== null && <span role="status" className="on-field text-small flex items-center gap-2 text-ink-2"><Loader aria-hidden strokeWidth={1.8} className="size-4" />Syncing <span className="mono">{done}%</span></span>;
  if (!wallet.wallet.imported && stats.stats.overall.trades === 0 && done !== null) return page(<FirstImport percent={done} />, syncing);

  const state = syncing || (
    <>
      <span role="status" className="on-field text-small text-ink-2">{wallet.lastError ? "" : !wallet.ready ? "No Helius key yet" : wallet.lastSyncAt ? timeAgo(wallet.lastSyncAt, now) : "Not synced yet"}</span>
      {wallet.ready && (
        <Button size="small" working={busy} onClick={sync} className="px-4! font-semibold!">
          <RefreshCw aria-hidden strokeWidth={2} className="size-4" />{busy ? "Syncing…" : wallet.lastError ? "Try again" : "Sync now"}
        </Button>
      )}
    </>
  );

  const ranges = [{ value: "month" as const, label: monthName(month, today) }, { value: "90" as const, label: "90 days" }, { value: "all" as const, label: "All" }];
  const period = ranges.find((one) => one.value === range)!.label;
  const filters: FilterGroup[] = [{ key: "tag", legend: "Tag", options: lists.tags.map(({ name }) => ({ value: name, label: name })), value: tag, none: "Any tag" }];
  const some = overall.trades > 0;
  const totals = !folded && (some || open.length > 0);
  const sol = (minor: number | null) => (minor === null ? "–" : solFigure(minor));

  return page(
    <>
      {wallet.lastError && done === null && <SyncFailed wallet={wallet} now={now} />}
      <div className={HERO}>
        {folded ? null : <section aria-label="Totals">
          <div className="flex flex-col gap-3.5 p-5 pb-2 desk:flex-row-reverse desk:items-start desk:justify-between desk:p-6 desk:pb-0">
            <div className="desk:w-80">
              <div className="flex gap-2">
                <div className="min-w-0 flex-1"><SegmentedControl small name="stats-range" legend="Stats for" hideLegend options={ranges} value={range} onChange={(days) => go({ days })} /></div>
                <FilterButton path={PATH} groups={filters} keep={place} />
              </div>
              <FilterLine path={PATH} groups={filters} keep={place} />
            </div>
            <div className="relative">
              <h2 className="eyebrow">{lead === "money" ? "Net" : lead === "r" ? "R" : "Rules"}, {period}</h2>
              {some ? (
                <div className="mt-2">
                  <Lead {...rules} r={overall.totalR} sum={{ minor: overall.net, currency: SOL_CURRENCY }} none={<p className="text-[1.75rem] font-semibold leading-9">Rules not checked yet</p>} className="text-[3.75rem] desk:text-[4.25rem]" />
                </div>
              ) : (
                <p className="mt-1 text-[1.75rem] font-semibold leading-9 text-ink-2">No results</p>
              )}
              {some && (
                <p className="mt-2 text-sm text-ink-2">
                  {!hidden && lead !== "money" && <><Pnl short minor={overall.net} currency={SOL_CURRENCY} /><span aria-hidden> SOL</span> · </>}
                  {!hidden && stats.solana?.eurNet && <><span className="mono text-base text-ink">{formatPnl(toMinor(stats.solana.eurNet), "EUR")}</span> · </>}
                  <span className="mono">{overall.trades}</span> {overall.trades === 1 ? "trade" : "trades"}
                </p>
              )}
              {some && !current.trades.some((trade) => trade.netMinor !== null) && <MoneyToggle className="-mb-3 -ml-3.5" />}
            </div>
          </div>
          {/* Another time or tag is another thread: it opens bead by bead, and only a sync adds to the one that's there. */}
          {(some || open.length > 0) && <div className="wide:-mt-21"><NetThread key={`${range === "month" ? month : range} ${tag}`} curve={curve} open={open.length} bare={hidden} /></div>}
        </section>}
        <div className={`desk:border-t desk:border-line ${totals ? "desk:grid desk:grid-cols-[minmax(300px,1fr)_minmax(0,2fr)]" : ""}`}>
          <div className={`flex flex-col gap-3.5 px-5 pb-5 pt-3.5 desk:p-6 ${totals ? "" : "desk:hidden"} ${folded ? "hidden" : ""}`}>
            {some && (overall.trades < calm.ratesFrom ? (
              <TooFew trades={overall.trades} />
            ) : (
              <div className="desk:[&>dl]:border-t-0 desk:[&>dl]:pt-0">
                <Rates rates={[{ label: "Won", note: `${overall.wins} of ${overall.trades}`, figure: winRate }, ...(hidden ? [] : [{ label: "Average win", note: "SOL", figure: sol(overall.avgWin) }, { label: "Average loss", note: "SOL", figure: sol(overall.avgLoss) }])]} />
              </div>
            ))}
            {open.length > 0 && <LeftOut><span className="mono">{open.length}</span> still open, not counted</LeftOut>}
          </div>
          <Today day={current} recent={props.recent} />
        </div>
        {folded && <FoldedTotals period={period} onOpen={openTotals} />}
      </div>

      <CoachPanel reviews={props.reviews} day={current} />
      <div className={`flex flex-col gap-5.5 desk:grid desk:gap-6 ${some && open.length > 0 ? "desk:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]" : ""}`}>
        {open.length > 0 && <div className="min-w-0 desk:order-2"><OpenPositions positions={open} now={now} /></div>}
        {some && <div className="min-w-0"><Breakdowns data={stats} period={period} /></div>}
      </div>
      <LastTrades compare={props.recent.compare} currency={SOL_CURRENCY} />
      <Days side="solana" today={today} days={props.days} next={props.next} filtered={tag !== ""} whole={current} currency={SOL_CURRENCY} month={month} weekStart={props.weekStart} onMonth={(next) => go({ month: next })} />
    </>,
    state,
  );
}

/** Today's trades on their own thread, with the plan they go by. */
function Today({ day, recent }: { day: SolanaJournalData["current"]; recent: SolanaJournalData["recent"] }) {
  const [planning, setPlanning] = useState(false);
  const { session } = day;
  const { sums: [net], r } = netOf(day.trades);
  const { calm } = useCalm();
  const rules = calm.lead === "money" ? null : rulesLeft(dayRules(day.trades, session.maxTrades));
  const written = isPlanned(session);
  return (
    <section aria-label="Today’s session" className="flex min-w-0 flex-col gap-2 border-t border-line p-5 desk:border-t-0 desk:p-6">
      <div className="flex items-center gap-2.5">
        <h2 className="eyebrow">Today</h2>
{net && <Pnl {...net} short r={r} sum className="text-xl" />}
        <OverBadge {...session} />
        <Button variant="ghost" size="small" aria-label={written ? "Edit session" : "Plan the session"} onClick={() => setPlanning(true)} className="-my-3 -mr-3 ml-auto">{written ? "Edit" : "Plan it"}</Button>
      </div>
      {(day.trades.length > 0 || session.maxTrades !== null) && <DayThreadChart trades={[...day.trades].reverse()} maxTrades={session.maxTrades} />}
      <div className="flex items-center gap-3">
        <p className="min-w-0 flex-1 text-sm text-ink-2 wrap-anywhere">
          {day.trades.length === 0 ? "No trades yet" : <TradeCount {...session} />}
          {rules && <> · {rules}</>}
          {session.mood && <> · mood <span className="mono">{session.mood}</span> of <span className="mono">5</span></>}
          {session.plan && <> · “{session.plan}”</>}
        </p>
        <ShotStack shots={session.screenshots} />
      </div>
      {net && <MoneyToggle className="-my-2 -ml-3.5 self-start" />}
      <Heads recent={recent} trades={day.trades} />
      <SessionSheet open={planning} onClose={() => setPlanning(false)} session={session} />
    </section>
  );
}

function SyncFailed({ wallet, now }: { wallet: SolanaStatus; now: number }) {
  return (
    <section aria-label="The last sync didn’t work" className="glass flex items-center gap-3 rounded-panel border-danger! px-4 py-3.5">
      <CloudOff aria-hidden strokeWidth={1.8} className="size-5.5 shrink-0 text-danger" />
      <div className="min-w-0">
        <p className="font-medium">The last sync didn’t work</p>
        <p className="text-small text-ink-2 wrap-anywhere">{wallet.lastSyncAt ? `Showing trades up to ${timeAgo(wallet.lastSyncAt, now)}` : "Nothing has come in yet"}. {wallet.lastError}</p>
      </div>
    </section>
  );
}

/** One field, one button. Adding the wallet starts the first import. */
function NoWallet() {
  const toast = useToast();
  const router = useRouter();
  const [address, setAddress] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  async function add(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError(undefined);
    setSaving(true);
    try {
      const saved = await saveWallet(address, null);
      if (!saved.ok) {
        // Whatever was pasted by mistake doesn't stay on the screen.
        setAddress("");
        return setError(saved.error);
      }
      const started = await syncWallet();
      if (started.ok) toast("Wallet added. First import started");
      else toast(started.error, { tone: "error" });
      router.refresh();
    } catch {
      setError("Couldn't add the wallet. Check your connection.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-label="No wallet yet" className={`${HERO} desk:max-w-140`}>
      <svg viewBox="0 0 362 130" aria-hidden className="block w-full">
        <path d="M20 106Q62 66 104 90T190 86T276 94T342 68" fill="none" strokeWidth={1.8} strokeDasharray="2 4" className="stroke-side" />
        {[[20, 106, 6], [104, 90, 9], [190, 86, 6], [276, 94, 11], [342, 68, 6]].map(([cx, cy, r]) => <circle key={cx} cx={cx} cy={cy} r={r} strokeWidth={1.2} strokeDasharray="3 2.5" className="fill-surface stroke-ink-2" />)}
      </svg>
      <form onSubmit={add} className="flex flex-col gap-4 p-5 desk:p-6">
        <h2 className="text-[1.375rem] font-semibold leading-7 tracking-[-0.02em]">No wallet yet</h2>
        {error && <FieldError>{error}</FieldError>}
        <Field id="wallet-address" label="Public wallet address" placeholder="Paste it here" autoComplete="off" autoCapitalize="none" spellCheck={false} figure required value={address} onChange={(e) => setAddress(e.target.value)} />
        <Button type="submit" working={saving}>{saving ? "Adding…" : "Add the wallet"}</Button>
        <p className="text-small text-ink-2">Only the public address. Trades are read, never made.</p>
      </form>
    </section>
  );
}

const IMPORT_BEADS = 24;

/** Beads fill in from the left as the trades arrive. */
function FirstImport({ percent: done }: { percent: number }) {
  const place = (i: number) => ({ x: 14 + (i * 334) / (IMPORT_BEADS - 1), y: 50 + 18 * Math.sin(i / 1.9) });
  const path = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => `${i === 0 ? "M" : "L"}${place(from + i).x.toFixed(1)} ${place(from + i).y.toFixed(1)}`).join("");
  const filled = Math.round((done / 100) * (IMPORT_BEADS - 1));
  return (
    <section aria-label="First import" className={`${HERO} desk:max-w-140`}>
      <div className="p-5 pb-0 desk:p-6 desk:pb-0">
        <h2 className="eyebrow">First import</h2>
        <p className="mono mt-2 text-[3.75rem] font-medium leading-none tracking-[-0.04em]">{done}<span className="ml-1 text-[1.375rem] tracking-normal text-ink-2">%</span></p>
      </div>
      <svg role="img" aria-label={`${done}% read`} viewBox="0 0 362 100" className="mt-5 block w-full">
        <path d={path(filled, IMPORT_BEADS - 1)} fill="none" strokeWidth={1.6} strokeDasharray="2 4" className="stroke-side" />
        <path d={path(0, filled)} fill="none" strokeWidth={1.8} className="stroke-side" />
        {Array.from({ length: IMPORT_BEADS }, (_, i) => {
          const { x, y } = place(i);
          return i <= filled ? <circle key={i} cx={x} cy={y} r={5} strokeWidth={1.6} className={i % 4 === 0 ? "fill-surface stroke-ink" : "fill-ink"} /> : <circle key={i} cx={x} cy={y} r={4.2} strokeWidth={1.1} strokeDasharray="2.5 2" className="fill-surface stroke-ink-2" />;
        })}
      </svg>
      <p className="p-5 pt-4 text-[0.9375rem] text-ink-2 desk:p-6">Reading your trades from the chain. You can leave this page.</p>
    </section>
  );
}
