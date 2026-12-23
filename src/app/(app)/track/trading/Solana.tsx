"use client";

import { ArrowDownLeft, ArrowUpRight, Minus, Plus, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { Card } from "@/components/Card";
import { Field, FieldError } from "@/components/Field";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Section } from "@/components/Section";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { dayMonth, instantParts } from "@/lib/dates";
import { VENUE_LABELS } from "@/lib/solana/stats";
import { formatSol } from "@/lib/trading";
import { updateTrade } from "@/server/actions/trading";
import type { SolanaDetail, SolanaFill } from "@/server/services/solana-positions";
import type { TradeView, TradingLists } from "@/server/services/trading";
import { Fact } from "./shared";

const compact = new Intl.NumberFormat("en-GB", { notation: "compact", maximumSignificantDigits: 3 });
const marketCap = (sol: number | null) => (sol === null ? "–" : `${compact.format(sol)} SOL`);
const sol = (text: string) => formatSol(Number(text));

/** "45 s", "20 min", "3 h 10 min", "4 days". */
function lasting(seconds: number | null): string {
  if (seconds === null) return "–";
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  return `${Math.floor(hours / 24)} days`;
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
  return (
    <>
      <Section label="Numbers" className="max-desk:order-4">
        <Card className="flex flex-col gap-4 p-5">
          <dl className="grid grid-cols-2 gap-x-3 gap-y-4">
            <Fact label="Put in"><span className="mono">{sol(solana.solIn)}</span></Fact>
            <Fact label="Got back"><span className="mono">{sol(solana.solOut)}</span></Fact>
            <Fact label="Market cap in"><span className="mono">{marketCap(solana.entryMarketCap)}</span></Fact>
            <Fact label="Market cap out"><span className="mono">{marketCap(solana.exitMarketCap)}</span></Fact>
            {open ? <Fact label="Still in"><span className="mono">{sol(solana.basisRemaining)}</span></Fact> : <Fact label="Held for"><span className="mono">{lasting(solana.holdingSeconds)}</span></Fact>}
            <Fact label="Token’s age"><span className="mono">{lasting(solana.tokenAgeSeconds)}</span></Fact>
            <Fact label="Bought on">{VENUE_LABELS[solana.venue]}</Fact>
            <Fact label="Setup">{trade.setup?.name ?? "–"}</Fact>
          </dl>
          {solana.notes.map((note) => <p key={note} className="text-small text-ink-2">{note}</p>)}
        </Card>
      </Section>
      {parts.length > 0 && (
        <Section label="Fees" aside={<span className="mono">{sol(trade.fees)}</span>} className="max-desk:order-5">
          <Card className="p-5">
            <dl className="flex flex-col gap-3">
              {parts.map(({ label, amount }) => (
                <div key={label} className="flex items-baseline justify-between gap-3 text-sm">
                  <dt className="text-ink-2">{label}</dt>
                  <dd className="mono">{sol(amount)}</dd>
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
    <Section label="Buys and sells" aside={<span className="mono">{fills.length}</span>}>
      <ListGroup label="Buys and sells">
        {fills.map((fill) => {
          const { word, Icon } = FILLS[fill.kind];
          const { date, time } = instantParts(fill.at);
          return (
            <ListRow
              key={`${fill.signature}-${fill.kind}`}
              leading={<span className="row grid size-10 place-items-center rounded-field text-ink-2"><Icon aria-hidden strokeWidth={1.8} className="size-4.5" /></span>}
              title={<>{word} <span className="mono font-normal text-ink-2">{compact.format(Number(fill.tokens))}</span></>}
              subtitle={<span className="mono">{dayMonth(date)}, {time}</span>}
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
