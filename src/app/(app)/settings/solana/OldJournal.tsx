"use client";

import { Check, Clock } from "lucide-react";
import { useRef, useState } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { dayMonth, fullDate, instantParts } from "@/lib/dates";
import type { Comparison, Totals } from "@/lib/solana/parity";
import { formatPnl, SOL_CURRENCY, minorPerUnit } from "@/lib/trading";
import { compareWithOldJournal, importOldJournal } from "@/server/actions/solana";
import type { ActionResult } from "@/server/actions/result";
import type { ImportStatus, Moved } from "@/server/services/solana-import";
import { Row, RowLabel, Section } from "../ui";

const DIFFERENCES_SHOWN = 20;
const MOVED = { reflections: "Trades with notes", tags: "Tags", ruleResults: "Rules marked", corrections: "Corrections", screenshots: "Screenshots" };
const day = (iso: string) => fullDate(instantParts(iso).date);
const number = (value: number) => value.toLocaleString("en-GB");

/** The move from the old Solana journal: its backup in, then every trade next to the old one. */
export function OldJournal({ old }: { old: ImportStatus | null }) {
  if (!old) {
    return (
      <Section title="Old journal">
        <Row>
          <RowLabel title="Bring in its backup" note="Wallet, notes, tags, rules and reviews" />
          <FileButton label="Choose the backup" words="Choose file" accept=".json,application/json" action={importOldJournal} done="The old journal is in" />
        </Row>
      </Section>
    );
  }
  const { moved, comparison, otherWallets } = old;
  // The screenshots don't come with a sync: a script copies them.
  const waiting = Object.entries(moved).some(([key, one]) => key !== "screenshots" && one.here < one.old);
  return (
    <>
      <Section title="Old journal" note={waiting ? "What belongs to a trade follows when a sync has brought that trade in." : undefined}>
        <Row>
          <RowLabel title={`Backup of ${day(old.backupAt)}`} note={`Brought in ${day(old.importedAt)}`} />
        </Row>
        {otherWallets.map((address) => (
          <Row key={address}>
            <RowLabel title={<>Another wallet, <span className="mono">{address}</span></>} note="Change to it above and sync, if you want its trades too" />
          </Row>
        ))}
        {(Object.keys(MOVED) as (keyof typeof MOVED)[]).filter((key) => moved[key].old > 0).map((key) => <MovedRow key={key} title={MOVED[key]} {...moved[key]} />)}
        <Row>
          <RowLabel title="Compare the trades" note={comparison ? `List added ${day(comparison.listAddedAt)}` : "With the CSV from its Trades page"} />
          <FileButton label="Choose the list of trades" words={comparison ? "Compare again" : "Choose file"} accept=".csv,text/csv" action={compareWithOldJournal} done="Compared" />
        </Row>
      </Section>
      {comparison && <SideBySide {...comparison} />}
    </>
  );
}

function FileButton({ label, words, accept, action, done }: { label: string; words: string; accept: string; action: (text: string) => Promise<ActionResult>; done: string }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [working, setWorking] = useState(false);

  async function choose(file: File | undefined) {
    if (!file) return;
    setWorking(true);
    try {
      const result = await action(await file.text());
      if (!result.ok) return toast(result.error, { tone: "error" });
      toast(done);
      pressField();
    } catch {
      toast("That didn’t work. Check your connection and try again.", { tone: "error" });
    } finally {
      setWorking(false);
    }
  }

  return (
    <>
      <input
        ref={input}
        type="file"
        accept={accept}
        aria-label={label}
        className="hidden"
        onChange={(event) => {
          void choose(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      <Button variant="quiet" size="small" working={working} onClick={() => input.current?.click()}>{working ? "Reading…" : words}</Button>
    </>
  );
}

function MovedRow({ title, old, here }: { title: string } & Moved) {
  const complete = here >= old;
  return (
    <Row>
      <RowLabel title={title} />
      <span className="mono">{complete ? number(old) : `${number(here)} of ${number(old)}`}</span>
      {complete ? <Check role="img" aria-label="All here" strokeWidth={2.4} className="size-4.5 text-ok-text" /> : <Clock role="img" aria-label="Waiting" strokeWidth={1.8} className="size-4.5 text-warn" />}
    </Row>
  );
}

const sol = ({ net }: Totals) => formatPnl(Math.round(Number(net) * minorPerUnit(SOL_CURRENCY)), SOL_CURRENCY);
const euro = ({ eur }: Totals) => formatPnl(Math.round(Number(eur) * 100), "EUR");
const FIGURES: { title: string; of: (totals: Totals) => string }[] = [
  { title: "Trades", of: ({ trades }) => number(trades) },
  { title: "Won and lost", of: ({ wins, losses }) => `${number(wins)} / ${number(losses)}` },
  { title: "Win rate", of: ({ winRate }) => (winRate === null ? "–" : `${winRate}%`) },
  { title: "Net in SOL", of: sol },
  { title: "Net in euro", of: euro },
];

function SideBySide({ old, here, differences }: Comparison) {
  const count = differences.length;
  return (
    <>
      <Section title="Side by side" aside={count === 0 ? <Badge tone="good">Every trade matches</Badge> : <Badge tone="warn">{number(count)} {count === 1 ? "differs" : "differ"}</Badge>}>
        {FIGURES.map(({ title, of }) => (
          <Row key={title}>
            <RowLabel title={title} />
            <dl className="mono grid grid-cols-[auto_auto] gap-x-3 text-right text-sm">
              <dt className="font-sans text-ink-2">Old</dt>
              <dd>{of(old)}</dd>
              <dt className="font-sans text-ink-2">Here</dt>
              <dd>{of(here)}</dd>
            </dl>
          </Row>
        ))}
      </Section>
      {count > 0 && (
        <Section title="Trades that differ" note={count > DIFFERENCES_SHOWN ? `And ${number(count - DIFFERENCES_SHOWN)} more.` : undefined}>
          {differences.slice(0, DIFFERENCES_SHOWN).map(({ token, openedAt, ref, what }) => {
            const { date, time } = instantParts(openedAt);
            return (
              <Row key={ref}>
                <RowLabel title={token} note={what} />
                <span className="mono text-small shrink-0 text-ink-2">{dayMonth(date)}, {time}</span>
              </Row>
            );
          })}
        </Section>
      )}
    </>
  );
}
