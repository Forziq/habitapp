"use client";

import { ArrowDownLeft, ArrowUpRight, Minus, Plus, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { useCalm } from "@/components/Calm";
import { Card } from "@/components/Card";
import { Field, FieldError } from "@/components/Field";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Section } from "@/components/Section";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { dayMonth, instantParts } from "@/lib/dates";
import { VENUE_LABELS } from "@/lib/solana/stats";
import { SOL_CURRENCY, formatPnl, formatSol, solFigure, toMinor } from "@/lib/trading";
import { updateTrade } from "@/server/actions/trading";
import type { SolanaDetail, SolanaFill } from "@/server/services/solana-positions";
import type { TradeView, TradingLists } from "@/server/services/trading";
import { StillInDial } from "./charts/marks";
import { after } from "./charts/OneTrade";
import { lasting } from "./rows";
import { Fact, LeftOut, Pnl, Rates, toneOf } from "./shared";

const compact = new Intl.NumberFormat("en-GB", { notation: "compact", maximumSignificantDigits: 3 });
const marketCap = (sol: number | null) => (sol === null ? "–" : `${compact.format(sol)} SOL`);
const sol = (text: string) => formatSol(Number(text));

const short = (text: string) => Number(text).toFixed(3);

/** Put in, came back and the fees. While it's open: what came back so far, and how long ago it was bought. */
export function SolanaRates({ trade, solana, now }: { trade: TradeView; solana: SolanaDetail; now: number }) {
  const open = solana.status === "open";
  const { hidden } = useCalm();
  const since = trade.entryAt === null ? null : Math.max(0, Math.round((now - Date.parse(trade.entryAt)) / 1000));
  return (
    <div className="flex flex-col gap-3.5">
      <Rates
        rates={[
          { label: "Put in", note: "SOL", figure: short(solana.solIn) },
          ...(hidden && !open ? [] : [{ label: open ? "Back so far" : "Got back", note: "SOL", figure: short(solana.solOut) }]),
          open ? { label: "Bought", note: "ago", figure: lasting(since).replace(/(\d+ h) \d+ min/, "$1") } : { label: "Fees", note: "SOL", figure: short(trade.fees) },
        ]}
      />
      {open && <LeftOut>There’s no live price, so no result until it’s closed</LeftOut>}
    </div>
  );
}

/** The one big number: what it came to, or what is still in while it's open. */
export function SolanaResult({ trade, solana, now }: { trade: TradeView; solana: SolanaDetail; now: number }) {
  const word = <span className="ml-2 text-[1.375rem] tracking-normal text-ink-2">SOL</span>;
  const inside = Number(solana.solIn);
  const { hidden } = useCalm();
  return (
    <>
      {solana.status === "open" ? (
        <div className="flex items-center gap-4">
          <span className="[&>svg]:size-20"><StillInDial part={inside > 0 ? Number(solana.basisRemaining) / inside : 0} /></span>
          <div>
            <p className="mono whitespace-nowrap text-[2.75rem] font-medium leading-none tracking-[-0.04em]">{Number(solana.basisRemaining).toFixed(2)}{word}</p>
            <p className="mt-1.5 text-sm text-ink-2">still in, of <span className="mono">{inside.toFixed(2)}</span> put in</p>
          </div>
        </div>
      ) : (
        <div>
          {trade.netMinor === null ? (
            <p className="text-[2.25rem] font-semibold leading-tight">No result</p>
          ) : hidden ? (
            <Pnl minor={trade.netMinor} currency={SOL_CURRENCY} r={trade.r} className="block text-[3.25rem] leading-none tracking-[-0.03em] desk:text-[3.5rem]" />
          ) : (
            <p className={`mono whitespace-nowrap text-[3.25rem] font-medium leading-none tracking-[-0.04em] desk:text-[3.5rem] ${toneOf(trade.netMinor)}`}>{solFigure(trade.netMinor)}{word}</p>
          )}
          <p className="mt-2 text-sm text-ink-2">
            {solana.roi !== null && <><span className="mono">{solana.roi < 0 ? "−" : "+"}{Math.abs(solana.roi * 100).toFixed(1)}%</span> · </>}
            {!hidden && solana.eur.net && <><span className="mono">{formatPnl(toMinor(solana.eur.net), "EUR")}</span> · </>}
            held <span className="mono">{lasting(solana.holdingSeconds)}</span>
          </p>
        </div>
      )}
      <div className="max-desk:hidden"><SolanaRates trade={trade} solana={solana} now={now} /></div>
    </>
  );
}

/** What the chain says about the trade. Market caps stand in for prices, which start with too many zeros to read. */
export function SolanaNumbers({ trade, solana }: { trade: TradeView; solana: SolanaDetail }) {
  const open = solana.status === "open";
  const parts = [
    { label: "Platform", amount: solana.fees.platform },
    { label: "Tips", amount: solana.fees.tip },
    { label: "Priority", amount: solana.fees.priority },
    { label: "Network", amount: solana.fees.network },
    { label: `Failed (${solana.failedAttempts})`, amount: solana.fees.failed },
  ].filter(({ amount }) => Number(amount) > 0);
  const most = Math.max(...parts.map(({ amount }) => Number(amount)), 1e-9);
  return (
    <>
      <Section label="Numbers" className="max-desk:order-4">
        <Card className="flex flex-col gap-4 p-5 desk:p-6">
          <dl className="grid grid-cols-3 gap-x-3 gap-y-4">
            <Fact label="Market cap in"><span className="mono">{marketCap(solana.entryMarketCap)}</span></Fact>
            {open ? <Fact label="Still in"><span className="mono">{sol(solana.basisRemaining)}</span></Fact> : <Fact label="Market cap out"><span className="mono">{marketCap(solana.exitMarketCap)}</span></Fact>}
            <Fact label="Held for">{open ? "Still open" : <span className="mono">{lasting(solana.holdingSeconds)}</span>}</Fact>
            <Fact label="Token’s age"><span className="mono">{lasting(solana.tokenAgeSeconds)}</span></Fact>
            <Fact label="Bought on">{VENUE_LABELS[solana.venue]}</Fact>
            <Fact label="Setup">{trade.setup?.name ?? "–"}</Fact>
          </dl>
          {solana.notes.map((note) => <p key={note} className="text-small text-ink-2">{note}</p>)}
        </Card>
      </Section>
      {parts.length > 0 && (
        <Section label="Fees" aside={<span className="mono on-field">{sol(trade.fees)}</span>} className="max-desk:order-5">
          <Card className="p-5 desk:p-6">
            <dl className="flex flex-col gap-3">
              {parts.map(({ label, amount }) => (
                <div key={label} className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-3 text-sm">
                  <dt className="text-ink-2">{label}</dt>
                  <dd aria-hidden className="relative h-0.5 rounded-full bg-track">
                    <span className="absolute inset-y-0 left-0 bg-side" style={{ width: `${(Number(amount) / most) * 100}%` }} />
                    <span className="absolute -top-[3px] size-2 -translate-x-1/2 rounded-full bg-side" style={{ left: `${Math.max(3, (Number(amount) / most) * 100)}%` }} />
                  </dd>
                  <dd className="mono text-right">{sol(amount).replace(" SOL", "")}</dd>
                </div>
              ))}
            </dl>
          </Card>
        </Section>
      )}
    </>
  );
}

/** Short answers sit side by side, sentences take the whole width. */
const SHORT = 24;

/** What Egor wrote in the old journal and nothing here asks for. */
export function OldReflection({ reflection }: Pick<SolanaDetail, "reflection">) {
  if (reflection.length === 0) return null;
  return (
    <Section label="From the old journal" className="max-desk:order-6">
      <Card className="p-5">
        <dl className="grid grid-cols-2 gap-x-3 gap-y-4">
          {reflection.map(({ label, text }) => (
            <Fact key={label} label={label} className={text.length > SHORT ? "col-span-2" : ""}><span className="whitespace-pre-line">{text}</span></Fact>
          ))}
        </dl>
      </Card>
    </Section>
  );
}

const FILLS: Record<SolanaFill["kind"], { word: string; Icon: LucideIcon }> = {
  buy: { word: "Bought", Icon: Plus },
  sell: { word: "Sold", Icon: Minus },
  received: { word: "Received", Icon: ArrowDownLeft },
  sent: { word: "Sent", Icon: ArrowUpRight },
};

export function Fills({ fills }: { fills: SolanaFill[] }) {
  if (fills.length === 0) return null;
  return (
    <Section label="Buys and sells" aside={<span className="mono on-field">{fills.length}</span>} className="max-desk:order-3">
      <ListGroup label="Buys and sells">
        {fills.map((fill, i) => {
          const { word, Icon } = FILLS[fill.kind];
          const { date, time } = instantParts(fill.at);
          return (
            <ListRow
              key={`${fill.signature}-${fill.kind}`}
              leading={<span className="row grid size-10 place-items-center rounded-full text-ink-2"><Icon aria-hidden strokeWidth={1.8} className="size-4.5" /></span>}
              title={<>{word} <span className="mono font-normal text-ink-2">{compact.format(Number(fill.tokens))}</span></>}
              subtitle={i === 0 ? <>{dayMonth(date)} at <span className="mono">{time}</span></> : <><span className="mono">{after(Date.parse(fill.at) - Date.parse(fills[0].at))}</span> later</>}
              after={
                <span className="mono shrink-0 text-right">
                  <span className="block font-medium">{fill.sol === null ? "–" : sol(fill.sol)}</span>
                  <span className="block text-xs leading-5 text-ink-2">{sol(fill.fees)} fees</span>
                </span>
              }
            />
          );
        })}
      </ListGroup>
    </Section>
  );
}

/** Egor's side of a Solana trade. The rest comes from the chain. */
export function SolanaForm({ id, trade, lists, setSaving, onClose }: { id: string; trade: TradeView; lists: TradingLists; setSaving: (saving: boolean) => void; onClose: () => void }) {
  const toast = useToast();
  const [setup, setSetup] = useState(trade.setup?.name ?? "");
  const [lesson, setLesson] = useState(trade.lesson ?? "");
  const [error, setError] = useState<string>();

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(undefined);
    setSaving(true);
    try {
      const result = await updateTrade({ id: trade.id, setup: setup.trim() || null, lesson: lesson.trim() || null });
      if (!result.ok) return setError(result.error);
      toast("Trade saved");
      pressField();
      onClose();
    } catch {
      setError("Couldn't save the trade. Check your connection.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form id={id} onSubmit={save} className="flex flex-col gap-4">
      {error && <FieldError>{error}</FieldError>}
      <Field id="solana-setup" label="Setup" list="solana-setups" autoComplete="off" value={setup} onChange={(e) => setSetup(e.target.value)} />
      <datalist id="solana-setups">{lists.setups.map((one) => <option key={one.id} value={one.name} />)}</datalist>
      <Field id="solana-lesson" label="Lesson" maxLength={500} autoComplete="off" value={lesson} onChange={(e) => setLesson(e.target.value)} />
      <p className="text-small text-ink-2">Amounts and times come from the chain.</p>
    </form>
  );
}
