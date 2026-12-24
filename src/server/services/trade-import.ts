// CSV import for the trading journal (§6): map the columns with a preset or a saved template,
// preview every row, skip trades already in the journal, then import and keep a report.
import { asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { csvTemplates, tradeImports, tradingAccounts, trades, type CsvTemplate, type ImportProblem } from "@/db/schema";
import { csvMapping, csvTable, dedupeKey, detectPreset, mapRow, PRESET_INFO, PRESETS, type CsvMapping, type CsvTable, type ImportedTrade, type Preset } from "@/lib/trade-csv";
import { LOGGED_SOURCES, minorToDecimal, TRADE_KINDS, type TradeKind } from "@/lib/trading";
import { invalid, notFound, parseInput, ServiceError } from "./errors";
import { accountFor } from "./practice";
import { currentTradingMode } from "./settings";
import { insertTrade, tradingDay } from "./trading";
import { id } from "./validation";

const MAX_CSV_CHARS = 5_000_000;
const MAX_ROWS = 5000;

export type TemplateView = { id: number; name: string; preset: Preset | null; source: CsvTemplate["source"]; accountId: number | null; mapping: CsvMapping };

const templateName = z.string().trim().min(1).max(60);

export const templateInput = z.strictObject({
  id: id.optional(),
  name: templateName,
  preset: z.enum(PRESETS).nullable().optional(),
  source: z.enum(LOGGED_SOURCES),
  accountId: id.nullable().optional(),
  mapping: csvMapping,
});

function templateView(row: CsvTemplate): TemplateView {
  const { id: templateId, name, preset, source, accountId, mapping } = row;
  // Read through the schema so a template saved before a new field gets its default.
  return { id: templateId, name, preset: preset ?? null, source, accountId, mapping: csvMapping.parse(mapping) };
}

export function listTemplates(): TemplateView[] {
  return getDb().select().from(csvTemplates).orderBy(asc(csvTemplates.name)).all().map(templateView);
}

/** Saves a mapping for reuse. Saving under a name that exists replaces that template. */
export function saveTemplate(input: z.input<typeof templateInput>): TemplateView {
  const { id: templateId, name, preset = null, source, accountId = null, mapping } = parseInput(templateInput, input);
  const db = getDb();
  if (accountId !== null) requireAccount(accountId);
  const taken = db.select({ id: csvTemplates.id }).from(csvTemplates).where(sql`lower(${csvTemplates.name}) = lower(${name})`).get();
  const target = templateId ?? taken?.id;
  if (templateId !== undefined && taken && taken.id !== templateId) throw new ServiceError("conflict", `There's already a template called “${name}”.`);
  const values = { name, preset, source, accountId, mapping, updatedAt: new Date() };
  const row =
    target === undefined
      ? db.insert(csvTemplates).values(values).returning().get()
      : db.update(csvTemplates).set(values).where(eq(csvTemplates.id, target)).returning().get();
  if (!row) throw notFound("Unknown template.");
  return templateView(row);
}

/** Deletes a template; past imports keep their reports. App only. */
export function deleteTemplate(templateId: number): void {
  getDb().transaction((tx) => {
    tx.update(tradeImports).set({ templateId: null }).where(eq(tradeImports.templateId, templateId)).run();
    if (tx.delete(csvTemplates).where(eq(csvTemplates.id, templateId)).run().changes === 0) throw notFound("Unknown template.");
  });
}

function requireAccount(accountId: number) {
  const account = getDb().select().from(tradingAccounts).where(eq(tradingAccounts.id, accountId)).get();
  if (!account) throw notFound("Unknown trading account.");
  return account;
}

export const importInput = z.strictObject({
  csv: z.string().min(1, "The file is empty.").max(MAX_CSV_CHARS, "The file is over 5 MB.").describe("The CSV file's text."),
  filename: z.string().trim().max(200).optional(),
  templateId: id.optional().describe("A saved template, from list_trading_lists."),
  mapping: csvMapping.optional().describe("Column mapping. Left out: the template's, else a preset the columns match."),
  source: z.enum(LOGGED_SOURCES).optional().describe("Default: the template's or preset's."),
  kind: z.enum(TRADE_KINDS).optional().describe("What every trade in the file is: ask Egor if it isn't clear. Default: the mode the Trading tab is in."),
  accountId: id.nullable().optional().describe("Sets the currency. Left out: the template's, or for paper trades the practice account he is playing now. null: none, and trades are in USD."),
});
export type ImportInput = z.input<typeof importInput>;

export type PreviewRow = {
  row: number;
  status: "new" | "duplicate" | "error";
  error: string | null;
  trade: { instrument: string; direction: string; day: string; entryAt: string; exitAt: string | null; size: string; pnl: string | null; fees: string } | null;
};

export type ImportPreview = {
  headers: string[];
  preset: Preset | null;
  mapping: CsvMapping | null;
  source: (typeof LOGGED_SOURCES)[number];
  accountId: number | null;
  counts: { rows: number; new: number; duplicate: number; error: number };
  rows: PreviewRow[];
};

export type ImportReport = ImportPreview & { importId: number; imported: number };

type Plan = {
  table: CsvTable;
  preset: Preset | null;
  mapping: CsvMapping | null;
  source: (typeof LOGGED_SOURCES)[number];
  kind: TradeKind;
  accountId: number | null;
  templateId: number | null;
};

function plan(input: z.output<typeof importInput>): Plan {
  const table = csvTable(input.csv);
  if (table.headers.length < 2 || table.rows.length === 0) throw invalid("That doesn't look like a CSV with a header row and trades.");
  if (table.rows.length > MAX_ROWS) throw invalid(`At most ${MAX_ROWS} rows at a time.`);
  const template = input.templateId ? templateView(requireTemplate(input.templateId)) : (matchingTemplate(table.headers) ?? null);
  const preset = template?.preset ?? detectPreset(table.headers);
  const mapping = input.mapping ?? template?.mapping ?? (preset ? PRESET_INFO[preset].mapping : null);
  const source = input.source ?? template?.source ?? (preset ? PRESET_INFO[preset].source : "futures");
  const kind = input.kind ?? currentTradingMode();
  return {
    table,
    preset,
    mapping,
    source,
    kind,
    accountId: accountFor(kind, source, input.accountId === undefined ? (template?.accountId ?? undefined) : input.accountId),
    templateId: template?.id ?? null,
  };
}

function requireTemplate(templateId: number): CsvTemplate {
  const row = getDb().select().from(csvTemplates).where(eq(csvTemplates.id, templateId)).get();
  if (!row) throw notFound("Unknown template.");
  return row;
}

/** The newest saved template whose columns are all in the file. */
function matchingTemplate(headers: string[]): TemplateView | undefined {
  const have = new Set(headers);
  return getDb()
    .select()
    .from(csvTemplates)
    .orderBy(desc(csvTemplates.updatedAt))
    .all()
    .map(templateView)
    .find(({ mapping: m }) =>
      [m.instrument, m.size, m.direction, m.entryTime, m.exitTime, m.entryPrice, m.exitPrice, m.buyTime, m.sellTime, m.buyPrice, m.sellPrice, m.pnl, m.stop, ...m.fees]
        .filter((c): c is string => !!c)
        .every((c) => have.has(c)),
    );
}

/** Every key already in the journal, removed trades included: Egor removed those on purpose. */
function knownKeys(keys: string[]): Set<string> {
  const found = new Set<string>();
  for (let i = 0; i < keys.length; i += 500) {
    for (const row of getDb().select({ key: trades.dedupeKey }).from(trades).where(inArray(trades.dedupeKey, keys.slice(i, i + 500))).all()) found.add(row.key);
  }
  return found;
}

/** Without an account. An account brings its own. */
const IMPORT_CURRENCY = "USD";

type Checked = { rows: PreviewRow[]; fresh: ImportedTrade[]; problems: ImportProblem[]; duplicates: number };

function check(table: CsvTable, mapping: CsvMapping): Checked {
  const results = table.rows.map((row) => mapRow(row, mapping));
  const known = knownKeys(results.flatMap((r) => (r.ok ? [dedupeKey(r.trade)] : [])));
  const rows: PreviewRow[] = [];
  const fresh: ImportedTrade[] = [];
  const problems: ImportProblem[] = [];
  let duplicates = 0;
  results.forEach((result, i) => {
    // Row 1 is the header, so the first trade is row 2, as in a spreadsheet.
    const row = i + 2;
    if (!result.ok) {
      problems.push({ row, error: result.error });
      rows.push({ row, status: "error", error: result.error, trade: null });
      return;
    }
    const { trade } = result;
    const key = dedupeKey(trade);
    const status = known.has(key) ? "duplicate" : "new";
    if (status === "duplicate") duplicates += 1;
    else {
      known.add(key);
      fresh.push(trade);
    }
    rows.push({
      row,
      status,
      error: null,
      trade: {
        instrument: trade.instrument,
        direction: trade.direction,
        day: tradingDay(trade.entryAt),
        entryAt: trade.entryAt.toISOString(),
        exitAt: trade.exitAt?.toISOString() ?? null,
        size: trade.size,
        pnl: trade.pnlMinor === null ? null : minorToDecimal(trade.pnlMinor, IMPORT_CURRENCY),
        fees: minorToDecimal(trade.feesMinor, IMPORT_CURRENCY),
      },
    });
  });
  return { rows, fresh, problems, duplicates };
}

/** Reads the file without saving anything. With no mapping that fits, it returns the columns to map by hand. */
export function previewImport(input: ImportInput): ImportPreview {
  const { table, preset, mapping, source, accountId } = plan(parseInput(importInput, input));
  const base = { headers: table.headers, preset, mapping, source, accountId };
  if (!mapping) return { ...base, counts: { rows: table.rows.length, new: 0, duplicate: 0, error: 0 }, rows: [] };
  const { rows, fresh, problems, duplicates } = check(table, mapping);
  return { ...base, counts: { rows: rows.length, new: fresh.length, duplicate: duplicates, error: problems.length }, rows };
}

/** Imports the new trades, each queued for review, and keeps a report. Rows with problems are left out, not fatal. */
export function commitImport(input: ImportInput): ImportReport {
  const parsed = parseInput(importInput, input);
  const { table, preset, mapping, source, kind, accountId, templateId } = plan(parsed);
  if (!mapping) throw invalid("Map the columns first.");
  return getDb().transaction(() => {
    const { rows, fresh, problems, duplicates } = check(table, mapping);
    if (fresh.length === 0) throw invalid(duplicates ? "Every trade in the file is in the journal already." : "No trades to import.");
    const report = getDb()
      .insert(tradeImports)
      .values({ templateId, filename: parsed.filename || "import.csv", rows: rows.length, imported: fresh.length, duplicates, problems })
      .returning({ id: tradeImports.id })
      .get();
    for (const trade of fresh) {
      insertTrade({ ...trade, source, kind, accountId, targetPrice: null, currency: IMPORT_CURRENCY, importId: report.id });
    }
    return {
      headers: table.headers,
      preset,
      mapping,
      source,
      accountId,
      counts: { rows: rows.length, new: fresh.length, duplicate: duplicates, error: problems.length },
      rows,
      importId: report.id,
      imported: fresh.length,
    };
  });
}

export type ImportItem = { id: number; filename: string; rows: number; imported: number; duplicates: number; problems: ImportProblem[]; createdAt: string };

export function recentImports(limit = 10): ImportItem[] {
  return getDb()
    .select()
    .from(tradeImports)
    .orderBy(desc(tradeImports.id))
    .limit(limit)
    .all()
    .map(({ id: importId, filename, rows, imported, duplicates, problems, createdAt }) => ({ id: importId, filename, rows, imported, duplicates, problems, createdAt: createdAt.toISOString() }));
}
