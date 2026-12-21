"use client";

import { FileUp, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card, SectionLabel } from "@/components/Card";
import { Field } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { SegmentedControl } from "@/components/SegmentedControl";
import { useToast } from "@/components/Toast";
import { Toggle } from "@/components/Toggle";
import { dayMonth, instantParts, shortDate } from "@/lib/dates";
import { DATE_ORDERS, DATE_ORDER_LABELS, PRESETS, PRESET_INFO, type CsvMapping } from "@/lib/trade-csv";
import { KIND_LABELS, LOGGED_SOURCES, SOURCE_LABELS, TRADE_KINDS, type TradeKind } from "@/lib/trading";
import { commitImport, deleteTemplate, previewImport, saveTemplate } from "@/server/actions/trading";
import type { ImportItem, ImportPreview, ImportReport, TemplateView } from "@/server/services/trade-import";
import type { TradingLists } from "@/server/services/trading";

type Props = { templates: TemplateView[]; accounts: TradingLists["accounts"]; imports: ImportItem[] };
type File_ = { name: string; csv: string };

const EMPTY: CsvMapping = { mode: "sides", instrument: "", size: "", fees: [], feesSigned: false, dateOrder: "ymd", timeZone: "Europe/Dublin" };
const SHOWN_ROWS = 20;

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
export function ImportView({ templates, accounts, imports }: Props) {
  const router = useRouter();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [file, setFile] = useState<File_ | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [mapping, setMapping] = useState<CsvMapping>(EMPTY);
  const [source, setSource] = useState<(typeof LOGGED_SOURCES)[number]>("futures");
  const [kind, setKind] = useState<TradeKind>("live");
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

  function change(patch: Partial<CsvMapping>) {
    setMapping((all) => ({ ...all, ...patch }));
    setChanged(true);
  }

  const columnField = (key: keyof CsvMapping, label: string, required: boolean) => (
    <ColumnSelect key={key} id={`column-${key}`} label={label} required={required} headers={preview?.headers ?? []} value={(mapping[key] as string | undefined) ?? ""} onChange={(value) => change({ [key]: value || undefined })} />
  );

  return (
    <div className="space-y-5 desk:max-w-3xl">
      <PageHeader title="Import trades" back={{ href: "/track/trading", label: "Trading" }} />
      <input ref={input} type="file" accept=".csv,text/csv,text/plain" aria-label="Choose a CSV file" className="hidden" onChange={(e) => choose(e.target.files?.[0])} />
      <Card className="space-y-3 p-4">
        <p>{file ? <><span className="font-semibold">{file.name}</span>, {preview?.counts.rows} rows</> : "Choose the CSV your platform exports. You see every row before anything is saved."}</p>
        <Button variant={file ? "quiet" : "primary"} disabled={pending} onClick={() => input.current?.click()}>
          <FileUp aria-hidden strokeWidth={1.75} className="size-4" />
          {file ? "Choose another file" : "Choose a CSV"}
        </Button>
      </Card>

      {report && (
        <Card as="section" aria-label="Import report" className="space-y-3 p-4">
          <h2 className="text-head">Imported {report.imported} {report.imported === 1 ? "trade" : "trades"}</h2>
          <p className="text-ink-2">{report.counts.duplicate} skipped as already in the journal, {report.counts.error} with problems. Each new trade is queued for Claude&apos;s review.</p>
          <Problems rows={report.rows} />
          <Button onClick={() => router.push("/track/trading?days=all")}>See the trades</Button>
        </Card>
      )}

      {preview && (
        <>
          <section aria-label="Columns" className="space-y-1.5">
            <SectionLabel trailing={preview.preset && <Badge>{PRESET_INFO[preview.preset].label}</Badge>}>Columns</SectionLabel>
            <Card className="space-y-4 p-4">
              {preview.mapping === null && <p className="text-ink-2">These columns are new to the app. Say what each one holds.</p>}
              <SegmentedControl name="import-source" legend="Market" options={LOGGED_SOURCES.map((value) => ({ value, label: SOURCE_LABELS[value] }))} value={source} onChange={(value) => { setSource(value); setChanged(true); }} />
              <SegmentedControl name="import-kind" legend="Type" options={TRADE_KINDS.map((value) => ({ value, label: KIND_LABELS[value] }))} value={kind} onChange={setKind} />
              <Field as="select" id="import-account" label="Account" value={accountId ?? ""} onChange={(e) => { setAccountId(e.target.value ? Number(e.target.value) : null); setChanged(true); }}>
                <option value="">None (US dollars)</option>
                {accounts.map((account) => (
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
                <span aria-hidden className="flex-1">Fees are negative in the file</span>
                <Toggle id="fees-signed" label="Fees are negative in the file" checked={mapping.feesSigned} onChange={(feesSigned) => change({ feesSigned })} />
              </div>
              {changed && <Button disabled={pending} onClick={check}>Check the rows</Button>}
            </Card>
          </section>

          {preview.mapping && !changed && (
            <section aria-label="Preview" className="space-y-1.5">
              <SectionLabel>Preview</SectionLabel>
              <Card className="space-y-3 p-4">
                <p>
                  <span className="font-semibold">{preview.counts.new} new</span>, {preview.counts.duplicate} already in the journal, {preview.counts.error} with problems.
                </p>
                <Problems rows={preview.rows} />
                <Button disabled={pending || preview.counts.new === 0} onClick={commit}>
                  Import {preview.counts.new} {preview.counts.new === 1 ? "trade" : "trades"}
                </Button>
              </Card>
              <ListGroup label="Rows">
                {preview.rows.filter((row) => row.trade).slice(0, SHOWN_ROWS).map(({ row, status, trade }) => (
                  <ListRow
                    key={row}
                    title={`${trade!.instrument} ${trade!.direction}`}
                    subtitle={`${shortDate(instantParts(trade!.entryAt).date)} ${instantParts(trade!.entryAt).time} · size ${trade!.size} · fees ${trade!.fees}`}
                    after={<span className="text-right"><span className="mono block">{trade!.pnl ?? (trade!.exitAt ? "–" : "Open")}</span>{status === "duplicate" && <span className="text-small block text-ink-2">In journal</span>}</span>}
                  />
                ))}
              </ListGroup>
              {preview.rows.length > SHOWN_ROWS && <p className="text-small px-1 text-ink-2">The first {SHOWN_ROWS} rows.</p>}
            </section>
          )}

          {preview.mapping && !changed && (
            <Card as="section" aria-label="Save as a template" className="space-y-3 p-4">
              <Field id="template-name" label="Template name" maxLength={60} autoComplete="off" value={templateName} onChange={(e) => setTemplateName(e.target.value)} />
              <Button variant="quiet" disabled={pending || !templateName.trim()} onClick={save}>Save as a template</Button>
              <p className="text-small text-ink-2">Files with the same columns use it by themselves.</p>
            </Card>
          )}
        </>
      )}

      {!preview && (
        <section aria-label="Where to find the CSV" className="space-y-1.5">
          <SectionLabel>Where to find the CSV</SectionLabel>
          <ListGroup label="Platforms">
            {PRESETS.map((preset) => (
              <ListRow key={preset} title={PRESET_INFO[preset].label} subtitle={PRESET_INFO[preset].how} />
            ))}
          </ListGroup>
        </section>
      )}

      {templates.length > 0 && (
        <section aria-label="Templates" className="space-y-1.5">
          <SectionLabel>Templates</SectionLabel>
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
                    icon={<Trash2 aria-hidden strokeWidth={1.75} className="size-5" />}
                  />
                }
              />
            ))}
          </ListGroup>
        </section>
      )}

      {imports.length > 0 && (
        <section aria-label="Past imports" className="space-y-1.5">
          <SectionLabel>Past imports</SectionLabel>
          <ListGroup label="Past imports">
            {imports.map((one) => (
              <ListRow key={one.id} title={one.filename} subtitle={`${dayMonth(instantParts(one.createdAt).date)} · ${one.imported} imported, ${one.duplicates} skipped, ${one.problems.length} with problems`} />
            ))}
          </ListGroup>
        </section>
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
    <ul aria-label="Problems" className="text-small space-y-1 text-ink-2">
      {problems.slice(0, 10).map(({ row, error }) => (
        <li key={row}>Row {row}: {error}</li>
      ))}
      {problems.length > 10 && <li>And {problems.length - 10} more.</li>}
    </ul>
  );
}
