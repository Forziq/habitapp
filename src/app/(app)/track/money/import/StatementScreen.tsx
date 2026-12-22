"use client";

import { CircleAlert, FileUp } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { pressField } from "@/components/shell/press";
import { PickMark } from "@/components/Tick";
import { useToast } from "@/components/Toast";
import { fullDate } from "@/lib/dates";
import { formatEntry, formatMoney, MONEY_KIND_LABELS } from "@/lib/money";
import type { StatementProblem } from "@/lib/statement";
import { importStatement, previewStatement, removeImported } from "@/server/actions/money";
import type { MoneyListItem } from "@/server/services/money";
import type { StatementLine, StatementPreview } from "@/server/services/statement-import";
import { ListPicker } from "../shared";

const SHOWN = 50;
const REASONS: Record<NonNullable<StatementLine["leftOut"]>, string> = {
  recorded: "In Money already",
  own: "Between your own accounts",
  unfinished: "Didn’t go through, or not yet",
  zero: "Nothing was paid",
  currency: "Only euro, dollars and pounds",
};
const HOW = [
  { title: "Revolut", how: "Your account → Statement → Excel. Pick the months you want." },
  { title: "Another bank", how: "Export the transactions as CSV." },
  { title: "Only a PDF", how: "Give it to Claude and say “add this statement to Money”." },
];

type Read = { csv: string; name: string } & StatementPreview;
type Done = { ids: number[]; list: string; month: string };

const isPossible = ({ leftOut }: StatementLine) => leftOut !== "currency" && leftOut !== "zero";
const entries = (count: number) => (count === 1 ? "1 entry" : `${count} entries`);

/** What the picked rows come to, per currency: "€412.35 spent". */
function totals(lines: StatementLine[]): string[] {
  const sums = new Map<string, number>();
  for (const { kind, currency, amountMinor } of lines) sums.set(`${kind} ${currency}`, (sums.get(`${kind} ${currency}`) ?? 0) + amountMinor);
  return [...sums].sort(([a], [b]) => a.localeCompare(b)).map(([key, minor]) => {
    const [kind, currency] = key.split(" ");
    return `${formatMoney(minor, currency)} ${kind === "income" ? "in" : "spent"}`;
  });
}

/** A bank statement into Money: choose the file, untick what doesn't belong, add. The file is only read, never kept. */
export function StatementScreen({ lists, usualList }: { lists: MoneyListItem[]; usualList: number }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [read, setRead] = useState<Read | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const [listId, setListId] = useState(usualList);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Done | null>(null);

  async function working<T extends { ok: boolean }>(action: () => Promise<T>): Promise<T | { ok: false; error: string }> {
    setBusy(true);
    try {
      return await action();
    } catch {
      return { ok: false, error: "That didn’t work. Check your connection and try again." };
    } finally {
      setBusy(false);
    }
  }

  async function choose(file: File | undefined) {
    if (!file || busy) return;
    const csv = await file.text();
    const result = await working(() => previewStatement(csv));
    if (!result.ok) return toast(result.error, { tone: "error" });
    setRead({ csv, name: file.name, ...result.data });
    setPicked(new Set(result.data.lines.filter((line) => line.leftOut === null).map((line) => line.row)));
    setDone(null);
  }

  async function add() {
    if (!read) return;
    const chosen = read.lines.filter((line) => picked.has(line.row));
    const result = await working(() => importStatement({ csv: read.csv, listId, rows: [...picked] }));
    if (!result.ok) return toast(result.error, { tone: "error" });
    setDone({ ids: result.data.ids, list: lists.find((list) => list.id === listId)!.name, month: chosen[0].date.slice(0, 7) });
    // The statement is gone from here too.
    setRead(null);
    pressField();
  }

  async function takeOut() {
    if (!done) return;
    const result = await working(() => removeImported(done.ids));
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast(`Took ${entries(done.ids.length)} out again`);
    setDone(null);
  }

  function toggle(row: number) {
    const next = new Set(picked);
    if (!next.delete(row)) next.add(row);
    setPicked(next);
  }

  const pickFile = () => input.current?.click();
  const chosen = read?.lines.filter((line) => picked.has(line.row)) ?? [];
  const fresh = read?.lines.filter((line) => line.leftOut === null) ?? [];
  const leftOut = read?.lines.filter((line) => line.leftOut !== null) ?? [];

  return (
    <div className="flex flex-col gap-6 desk:max-w-280">
      <PageHeader title="Import a statement" back={{ href: "/track/money", label: "Money" }} />
      <input
        ref={input}
        type="file"
        accept=".csv,.tsv,text/csv,text/plain,application/vnd.ms-excel"
        aria-label="Choose a bank statement"
        className="hidden"
        onChange={(event) => {
          void choose(event.target.files?.[0]);
          event.target.value = "";
        }}
      />

      {done ? (
        <Card as="section" hero aria-label="Imported" className="flex flex-col gap-5 p-5 desk:max-w-xl desk:p-8">
          <h2 className="flex items-end gap-4">
            <span className="mono text-[5rem] font-medium leading-none">{done.ids.length}</span>
            <span className="pb-1.5 text-lg font-medium leading-6">{done.ids.length === 1 ? "entry" : "entries"} added<br />to {done.list}</span>
          </h2>
          <p className="text-sm text-ink-2">The statement itself wasn’t kept.</p>
          <div className="flex flex-wrap gap-3">
            <Button variant="quiet" working={busy} onClick={() => void takeOut()} className="flex-1 px-3!">Take them out</Button>
            <Button href={`/track/money?month=${done.month}`} className="flex-1 px-3!">See them</Button>
          </div>
        </Card>
      ) : read ? (
        <div className="flex flex-col gap-6 desk:grid desk:grid-cols-[1fr_1.6fr] desk:items-start">
          <Card as="section" hero aria-label="What will be added" className="flex flex-col gap-5 p-5 desk:sticky desk:top-6 desk:p-8">
            <div>
              <h2 className="flex items-end gap-3">
                <span className="mono text-[3.25rem] font-medium leading-none tracking-[-0.03em]">{chosen.length}</span>
                <span className="pb-1 text-lg font-medium leading-6">{chosen.length === 1 ? "payment" : "payments"} to add</span>
              </h2>
              <p className="mono mt-2 text-sm text-ink-2">{chosen.length > 0 ? totals(chosen).join(" · ") : "€0.00"}</p>
            </div>
            <ListPicker name="statement-list" lists={lists} value={listId} onChange={setListId} />
            <div className="flex flex-col gap-2.5">
              <Button working={busy} disabled={chosen.length === 0} onClick={() => void add()}>{busy ? "Adding…" : `Add ${entries(chosen.length)}`}</Button>
              <Button variant="ghost" size="small" disabled={busy} onClick={pickFile} className="self-center">Choose another file</Button>
            </div>
          </Card>
          <div className="flex min-w-0 flex-col gap-6">
            {read.problems.length > 0 && <Problems problems={read.problems} />}
            {fresh.length > 0 ? (
              <Lines label="New" node="filled" lines={fresh} picked={picked} onToggle={toggle} />
            ) : (
              <p className="glass rounded-panel p-5 text-sm text-ink-2">Nothing new in this statement.</p>
            )}
            {leftOut.length > 0 && <Lines label="Left out" lines={leftOut} picked={picked} onToggle={toggle} />}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-6 desk:grid desk:grid-cols-2 desk:items-start">
          <Card className="p-5 desk:p-6">
            <button type="button" disabled={busy} onClick={pickFile} className="flex min-h-36 w-full flex-col items-center justify-center gap-3 rounded-button border border-dashed border-ink-3 font-medium transition-colors duration-fast hover:border-accent">
              <FileUp aria-hidden strokeWidth={1.8} className="size-6" />
              {busy ? "Reading…" : "Choose a statement"}
            </button>
            <p className="text-small mt-3 text-ink-2">You see every payment first. The file is read, never kept.</p>
          </Card>
          <Section label="Where to find it">
            <ListGroup label="Where to find it">
              {HOW.map(({ title, how }) => <ListRow key={title} title={title} subtitle={how} />)}
            </ListGroup>
          </Section>
        </div>
      )}
    </div>
  );
}

/** Rows to tick or untick. The whole row is the target. */
function Lines({ label, node, lines, picked, onToggle }: { label: string; node?: "filled"; lines: StatementLine[]; picked: ReadonlySet<number>; onToggle: (row: number) => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? lines : lines.slice(0, SHOWN);
  return (
    <Section label={label} node={node} aside={<span className="mono">{lines.length}</span>}>
      <ListGroup label={label}>
        {shown.map((line) => {
          const name = line.note || MONEY_KIND_LABELS[line.kind];
          const possible = isPossible(line);
          return (
            <li key={line.row} className="border-t border-line first:border-t-0">
              <label className={`flex min-h-16 items-center gap-3 px-(--row-x) py-2.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-accent ${possible ? "cursor-pointer hover:bg-row" : ""}`}>
                <input type="checkbox" checked={picked.has(line.row)} disabled={!possible} onChange={() => onToggle(line.row)} className="sr-only" />
                <span className={possible ? "" : "invisible"}><PickMark picked={picked.has(line.row)} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium wrap-anywhere">{name}</span>
                  <span className="text-small mt-0.5 block text-ink-2"><span className="mono">{fullDate(line.date)}</span>{line.leftOut && <> · {REASONS[line.leftOut]}</>}</span>
                </span>
                <span className={`figure-sm shrink-0 whitespace-nowrap ${line.kind === "income" ? "text-ok-text" : ""}`}>{line.leftOut === "currency" ? `${(line.amountMinor / 100).toFixed(2)} ${line.currency}` : formatEntry(line.kind, line.amountMinor, line.currency)}</span>
              </label>
            </li>
          );
        })}
        {lines.length > SHOWN && (
          <li className="border-t border-line">
            <button type="button" onClick={() => setAll(!all)} className="min-h-12 w-full text-sm font-medium text-accent -outline-offset-2">{all ? "Show fewer" : `Show all ${lines.length}`}</button>
          </li>
        )}
      </ListGroup>
    </Section>
  );
}

function Problems({ problems }: { problems: StatementProblem[] }) {
  return (
    <Section label="Can’t be read" aside={<span className="mono">{problems.length}</span>}>
      <Card className="p-5">
        <ul aria-label="Can’t be read" className="flex flex-col gap-2 text-sm">
          {problems.slice(0, 10).map(({ row, error }) => (
            <li key={row} className="flex gap-2 text-danger">
              <CircleAlert aria-hidden strokeWidth={1.8} className="mt-0.5 size-4 shrink-0" />
              <span>Row {row}: {error}</span>
            </li>
          ))}
          {problems.length > 10 && <li>And {problems.length - 10} more.</li>}
        </ul>
      </Card>
    </Section>
  );
}
