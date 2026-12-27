"use client";

import { CircleAlert, FileUp, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Badge } from "@/components/Badge";
import { useCalm } from "@/components/Calm";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Field } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { SegmentedControl } from "@/components/SegmentedControl";
import { useToast } from "@/components/Toast";
import { Toggle } from "@/components/Toggle";
import { dayMonth, instantParts, shortDate } from "@/lib/dates";
import { DATE_ORDERS, DATE_ORDER_LABELS, PRESETS, PRESET_INFO, type CsvMapping } from "@/lib/trade-csv";
import { KIND_LABELS, LOGGED_SOURCES, SIDE_LABELS, SOURCE_LABELS, TRADE_KINDS, parseMoney, type TradeKind, type TradingMode } from "@/lib/trading";
import { updateSettings } from "@/server/actions/settings";
import { commitImport, deleteTemplate, previewImport, saveTemplate } from "@/server/actions/trading";
import type { ImportItem, ImportPreview, ImportReport, TemplateView } from "@/server/services/trade-import";
import type { TradingLists } from "@/server/services/trading";
import { LevelTile } from "../charts/marks";
import { Fact, Pnl } from "../shared";

type Props = { /** The one the Trading tab is in. */ mode: TradingMode; templates: TemplateView[]; accounts: TradingLists["accounts"]; imports: ImportItem[] };
type File_ = { name: string; csv: string };

const EMPTY: CsvMapping = { mode: "sides", instrument: "", size: "", fees: [], feesSigned: false, dateOrder: "ymd", timeZone: "Europe/Dublin" };
const SHOWN_ROWS = 20;
const STEPS = ["File", "Columns", "Check", "Done"];

const SIDES: [keyof CsvMapping, string, boolean][] = [
  ["direction", "Direction (long or short)", true],
  ["entryTime", "Entry time", true],
  ["exitTime", "Exit time", false],
  ["entryPrice", "Entry price", true],
  ["exitPrice", "Exit price", false],
];
const BUY_SELL: [keyof CsvMapping, string, boolean][] = [
  ["buyTime", "Buy time", true],
  ["sellTime", "Sell time", true],
  ["buyPrice", "Buy price", true],
  ["sellPrice", "Sell price", true],
];

/** CSV import: choose a file, check the columns, look at the rows, import. Nothing is saved before Import. */
export function ImportView({ mode, templates, accounts, imports }: Props) {
  const router = useRouter();
  const { locked } = useCalm();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [file, setFile] = useState<File_ | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [mapping, setMapping] = useState<CsvMapping>(EMPTY);
  const [source, setSource] = useState<(typeof LOGGED_SOURCES)[number]>("futures");
  const [kind, setKind] = useState<TradeKind>(mode);
  const [accountId, setAccountId] = useState<number | null>(null);
  const [templateName, setTemplateName] = useState("");
  const [changed, setChanged] = useState(false);
  const [report, setReport] = useState<ImportReport | null>(null);

  const clean = (m: CsvMapping) => Object.fromEntries(Object.entries(m).filter(([, value]) => value !== "" && value !== undefined)) as CsvMapping;

  function show(result: ImportPreview) {
    setPreview(result);
    setMapping(result.mapping ?? EMPTY);
    setSource(result.source);
    setAccountId(result.accountId);
    setChanged(result.mapping === null);
  }

  async function choose(chosen: File | undefined) {
    if (!chosen) return;
    const next = { name: chosen.name, csv: await chosen.text() };
    if (input.current) input.current.value = "";
    startTransition(async () => {
      const result = await previewImport({ csv: next.csv });
      if (!result.ok) return void toast(result.error, { tone: "error" });
      setFile(next);
      setReport(null);
      show(result.data);
      setTemplateName(result.data.preset ? PRESET_INFO[result.data.preset].label : "");
    });
  }

  function check() {
    if (!file) return;
    startTransition(async () => {
      const result = await previewImport({ csv: file.csv, mapping: clean(mapping), source, accountId });
      if (!result.ok) return void toast(result.error, { tone: "error" });
      show(result.data);
    });
  }

  function save() {
    startTransition(async () => {
      const result = await saveTemplate({ name: templateName, preset: preview?.preset ?? null, source, accountId, mapping: clean(mapping) });
      toast(result.ok ? "Template saved" : result.error, result.ok ? undefined : { tone: "error" });
    });
  }

  function commit() {
    if (!file) return;
    startTransition(async () => {
      const result = await commitImport({ csv: file.csv, filename: file.name, mapping: clean(mapping), source, kind, accountId });
      if (!result.ok) return void toast(result.error, { tone: "error" });
      setReport(result.data);
      setPreview(null);
      setFile(null);
    });
  }

  /** Opens the journal where the imported trades are: their mode and their latest month. */
  function see() {
    startTransition(async () => {
      if (kind !== "backtest" && kind !== mode) await updateSettings({ tradingMode: kind });
      const latest = report?.rows.flatMap((row) => (row.trade ? [row.trade.day] : [])).sort().at(-1);
      router.push(kind === "backtest" ? "/track/trading?kind=backtest" : `/track/trading?days=all${latest ? `&month=${latest.slice(0, 7)}` : ""}`);
    });
  }

  function change(patch: Partial<CsvMapping>) {
    setMapping((all) => ({ ...all, ...patch }));
    setChanged(true);
  }

  const columnField = (key: keyof CsvMapping, label: string, required: boolean) => (
    <ColumnSelect key={key} id={`column-${key}`} label={label} required={required} headers={preview?.headers ?? []} value={(mapping[key] as string | undefined) ?? ""} onChange={(value) => change({ [key]: value || undefined })} />
  );

  const currency = accounts.find((account) => account.id === accountId)?.currency ?? "USD";
  const step = report ? 3 : !preview ? 0 : preview.mapping && !changed ? 2 : 1;
  const rows = preview?.rows.filter((row) => row.trade) ?? [];
  const fresh = rows.filter((row) => row.status !== "duplicate");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Import trades" back={{ href: "/track/trading", label: SIDE_LABELS.futures_forex }} subtitle={file ? `${file.name}, ${preview?.counts.rows ?? 0} rows` : undefined} />
      <input ref={input} type="file" accept=".csv,text/csv,text/plain" aria-label="Choose a CSV file" className="hidden" onChange={(e) => choose(e.target.files?.[0])} />
      <ol aria-label="Steps" className="grid grid-cols-4 gap-2">
        {STEPS.map((name, index) => (
          <li key={name} aria-current={index === step ? "step" : undefined} className={`border-b-[3px] pb-2.5 text-sm ${index === step ? "border-accent font-semibold" : `text-ink-2 ${index < step ? "border-ink" : "border-track"}`}`}>
            <span className="mono mr-1.5">{index + 1}</span>
            {name}
          </li>
        ))}
      </ol>

      {report && (
        <Card as="section" hero aria-label="Import report" className="flex flex-col gap-5 p-5 desk:max-w-xl desk:p-8">
          <h2 className="flex items-end gap-4">
            <span className="mono text-[5rem] font-medium leading-none">{report.imported}</span>
            <span className="pb-1.5 text-lg font-medium leading-6">{report.imported === 1 ? "trade" : "trades"}<br />imported</span>
          </h2>
          <dl className="grid grid-cols-2 gap-3">
            <Fact label="Skipped"><span className="mono text-xl">{report.counts.duplicate}</span><span className="text-small block font-normal text-ink-2">already there</span></Fact>
            <Fact label="Left out"><span className="mono text-xl">{report.counts.error}</span><span className="text-small block font-normal text-ink-2">with problems</span></Fact>
          </dl>
          <Problems rows={report.rows} />
          <p className="text-small text-ink-2">Each new trade is queued for Claude&apos;s review.</p>
          <div className="flex gap-3">
            <Button variant="quiet" disabled={pending} onClick={() => input.current?.click()} className="flex-1 px-3!">Another file</Button>
            <Button disabled={pending} onClick={see} className="flex-1 px-3!">See the trades</Button>
          </div>
        </Card>
      )}

      {preview && (
        <div className="flex flex-col gap-6 desk:grid desk:grid-cols-2 desk:items-start">
          {preview.mapping && !changed && (
            <section aria-label="Preview" className="flex min-w-0 flex-col gap-6 desk:order-2">
              {preview.counts.error > 0 && (
                <Section label="To fix" node="filled" aside={<span className="mono">{preview.counts.error}</span>}>
                  <Card className="p-5"><Problems rows={preview.rows} /></Card>
                </Section>
              )}
              <Section label="New" aside={<span className="mono">{preview.counts.new}</span>}>
                {fresh.length === 0 ? (
                  <p className="glass rounded-panel p-5 text-sm text-ink-2">Every row is in the journal already.</p>
                ) : (
                  <ListGroup label="Rows">
                    {fresh.slice(0, SHOWN_ROWS).map(({ row, trade }) => {
                      const at = instantParts(trade!.entryAt);
                      const pnl = parseMoney(trade!.pnl);
                      return (
                        <ListRow
                          key={row}
                          leading={<LevelTile direction={trade!.direction === "short" ? "short" : "long"} />}
                          title={<>{trade!.instrument} <span className="font-normal text-ink-2">{trade!.direction}</span></>}
                          subtitle={`${shortDate(at.date)} ${at.time} · size ${trade!.size}${locked ? "" : ` · fees ${trade!.fees}`}`}
                          after={pnl !== null ? <Pnl always minor={pnl} currency={currency} /> : <span className="text-ink-2">{trade!.exitAt ? "–" : "Open"}</span>}
                        />
                      );
                    })}
                  </ListGroup>
                )}
                {fresh.length > SHOWN_ROWS && <p className="text-small text-ink-2">The first {SHOWN_ROWS} rows.</p>}
              </Section>
              {preview.counts.duplicate > 0 && (
                <p className="glass rounded-panel p-5 text-sm text-ink-2">
                  {preview.counts.duplicate} {preview.counts.duplicate === 1 ? "row matches a trade" : "rows match trades"} already in the journal, left alone.
                </p>
              )}
              <Button disabled={preview.counts.new === 0} working={pending} onClick={commit}>
                {pending ? "Importing…" : `Import ${preview.counts.new} ${preview.counts.new === 1 ? "trade" : "trades"}`}
              </Button>
              <Card as="section" aria-label="Save as a template" className="flex flex-col gap-3 p-5">
                <div className="flex items-end gap-3">
                  <Field id="template-name" label="Keep this column set-up as" maxLength={60} autoComplete="off" value={templateName} onChange={(e) => setTemplateName(e.target.value)} className="flex-1" />
                  <Button variant="quiet" aria-label="Save as a template" disabled={pending || !templateName.trim()} onClick={save}>Save</Button>
                </div>
                <p className="text-small text-ink-2">Files with the same columns use it by themselves.</p>
              </Card>
            </section>
          )}

          <Section label="Columns" node={step === 1 ? "filled" : "open"} aside={preview.preset && <Badge>{PRESET_INFO[preview.preset].label}</Badge>}>
            <Card className="flex flex-col gap-4 p-5 desk:p-6">
              {preview.mapping === null && <p className="text-sm text-ink-2">These columns are new to the app. Say what each one holds.</p>}
              <SegmentedControl name="import-source" legend="Market" options={LOGGED_SOURCES.map((value) => ({ value, label: SOURCE_LABELS[value] }))} value={source} onChange={(value) => { setSource(value); setChanged(true); }} />
              <SegmentedControl name="import-kind" legend="Type" options={TRADE_KINDS.map((value) => ({ value, label: KIND_LABELS[value] }))} value={kind}
                // Practice accounts only take paper trades.
                onChange={(value) => { setKind(value); if (value !== "paper" && accounts.some((account) => account.id === accountId && account.practice)) { setAccountId(null); setChanged(true); } }} />
              <Field as="select" id="import-account" label="Account" value={accountId ?? ""} onChange={(e) => { setAccountId(e.target.value ? Number(e.target.value) : null); setChanged(true); }}>
                <option value="">None (US dollars)</option>
                {accounts.filter((account) => !account.practice || kind === "paper").map((account) => (
                  <option key={account.id} value={account.id}>{account.name} ({account.currency})</option>
                ))}
              </Field>
              <SegmentedControl
                name="import-mode"
                legend="The file has"
                options={[{ value: "sides", label: "Entry and exit" }, { value: "buySell", label: "Buy and sell" }]}
                value={mapping.mode}
                onChange={(mode) => change({ mode })}
              />
              <div className="grid grid-cols-1 gap-3 desk:grid-cols-2">
                {columnField("instrument", "Instrument", true)}
                {columnField("size", "Size", true)}
                {(mapping.mode === "sides" ? SIDES : BUY_SELL).map(([key, label, required]) => columnField(key, label, required))}
                {columnField("pnl", "P&L", false)}
                {columnField("stop", "Stop", false)}
                {[0, 1].map((slot) => (
                  <ColumnSelect
                    key={slot}
                    id={`column-fee-${slot}`}
                    label={slot === 0 ? "Fees" : "More fees"}
                    headers={preview.headers}
                    value={mapping.fees[slot] ?? ""}
                    onChange={(value) => {
                      const fees = [...mapping.fees];
                      fees[slot] = value;
                      change({ fees: fees.filter(Boolean) });
                    }}
                  />
                ))}
                <Field as="select" id="import-dates" label="Dates" value={mapping.dateOrder} onChange={(e) => change({ dateOrder: e.target.value as CsvMapping["dateOrder"] })}>
                  {DATE_ORDERS.map((order) => (
                    <option key={order} value={order}>{DATE_ORDER_LABELS[order]}</option>
                  ))}
                </Field>
                <Field id="import-zone" label="Time zone of the file" list="time-zones" autoComplete="off" value={mapping.timeZone} onChange={(e) => change({ timeZone: e.target.value })} />
              </div>
              <datalist id="time-zones">
                {["Europe/Dublin", "America/New_York", "America/Chicago", "UTC", "Etc/GMT-2", "Etc/GMT-3"].map((zone) => (
                  <option key={zone} value={zone} />
                ))}
              </datalist>
              <div className="flex items-center gap-3">
                <span aria-hidden className="flex-1 font-medium">Fees are negative in the file</span>
                <Toggle id="fees-signed" label="Fees are negative in the file" checked={mapping.feesSigned} onChange={(feesSigned) => change({ feesSigned })} />
              </div>
              {changed && <Button working={pending} onClick={check}>{pending ? "Checking…" : "Check the rows"}</Button>}
              <Button variant="ghost" size="small" disabled={pending} onClick={() => input.current?.click()} className="self-center">Choose another file</Button>
            </Card>
          </Section>
        </div>
      )}

      {!preview && !report && (
        <div className="flex flex-col gap-6 desk:grid desk:grid-cols-2 desk:items-start">
          <Card className="p-5 desk:p-6">
            <button type="button" disabled={pending} onClick={() => input.current?.click()} className="flex min-h-36 w-full flex-col items-center justify-center gap-3 rounded-button border border-dashed border-ink-3 font-medium transition-colors duration-fast hover:border-accent">
              <FileUp aria-hidden strokeWidth={1.8} className="size-6" />
              {pending ? "Reading…" : "Choose a CSV"}
            </button>
            <p className="text-small mt-3 text-ink-2">You see every row before anything is saved.</p>
          </Card>
          <Section label="Where to find the CSV">
            <ListGroup label="Platforms">
              {PRESETS.map((preset) => (
                <ListRow key={preset} title={PRESET_INFO[preset].label} subtitle={PRESET_INFO[preset].how} />
              ))}
            </ListGroup>
          </Section>
          {templates.length > 0 && (
            <Section label="Saved column set-ups">
              <ListGroup label="Templates">
                {templates.map((template) => (
                  <ListRow
                    key={template.id}
                    title={template.name}
                    subtitle={`${SOURCE_LABELS[template.source]} · ${template.mapping.timeZone}`}
                    trailing={
                      <IconButton
                        label={`Delete template ${template.name}`}
                        onClick={() => startTransition(async () => {
                          const result = await deleteTemplate(template.id);
                          if (!result.ok) toast(result.error, { tone: "error" });
                        })}
                        icon={<Trash2 aria-hidden strokeWidth={1.8} className="size-4.5" />}
                      />
                    }
                  />
                ))}
              </ListGroup>
            </Section>
          )}
          {imports.length > 0 && (
            <Section label="Past imports">
              <ListGroup label="Past imports">
                {imports.map((one) => (
                  <ListRow key={one.id} title={one.filename} subtitle={`${dayMonth(instantParts(one.createdAt).date)} · ${one.imported} imported, ${one.duplicates} skipped, ${one.problems.length} with problems`} />
                ))}
              </ListGroup>
            </Section>
          )}
        </div>
      )}
    </div>
  );
}

function ColumnSelect({ id, label, required, headers, value, onChange }: { id: string; label: string; required?: boolean; headers: string[]; value: string; onChange: (value: string) => void }) {
  // A template's column that this file doesn't have stays visible, so it can be changed.
  const options = value && !headers.includes(value) ? [value, ...headers] : headers;
  return (
    <Field as="select" id={id} label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{required ? "Pick a column" : "None"}</option>
      {options.map((header) => (
        <option key={header} value={header}>{header}</option>
      ))}
    </Field>
  );
}

function Problems({ rows }: { rows: ImportPreview["rows"] }) {
  const problems = rows.filter((row) => row.status === "error");
  if (problems.length === 0) return null;
  return (
    <ul aria-label="Problems" className="flex flex-col gap-2 text-sm">
      {problems.slice(0, 10).map(({ row, error }) => (
        <li key={row} className="flex gap-2 text-danger">
          <CircleAlert aria-hidden strokeWidth={1.8} className="mt-0.5 size-4 shrink-0" />
          <span>Row {row}: {error}</span>
        </li>
      ))}
      {problems.length > 10 && <li>And {problems.length - 10} more.</li>}
    </ul>
  );
}
