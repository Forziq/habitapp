// Finding a perfume's details in two free public databases without a key: ScentVerdict, through the MCP server it offers
// to any app, and Scento's API when that has nothing. Only facts are kept (names, strength, year, notes): their verdicts,
// texts and guesses in hours stay with them. Only the name he typed is sent.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { z } from "zod";
import { isVault, nameKey, PHASES, VAULT, type Phase, type VaultFound } from "@/lib/perfumes";
import { editDistance, typosAllowed } from "@/lib/words";
import { env } from "./env";
import { reportError } from "./report-error";
import type { FoundDetails, FoundPerfume } from "./services/perfumes";

const TIMEOUT_MS = 8000;
const RETRY_MS = 1000;
/** ScentVerdict lists other houses' copies too, so a few more are asked for than are shown. */
const ASKED = 20;
const SHOWN = 8;
const CLIENT = { name: "perfume-lookup", version: "1.0.0" };

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const isBusy = (error: unknown) => (error as { code?: unknown }).code === 429;

// ScentVerdict ------------------------------------------------------------------------------------

/** Its session stays open for the next question, which comes a moment later while he types. */
const IDLE_MS = 60_000;
let session: { url: string; client: Promise<Client>; timer: NodeJS.Timeout } | null = null;

function closeSession(): void {
  if (!session) return;
  clearTimeout(session.timer);
  session.client.then((client) => client.close()).catch(() => {});
  session = null;
}

function openSession(url: string): Promise<Client> {
  if (session?.url !== url) closeSession();
  if (session) {
    session.timer.refresh();
    return session.client;
  }
  const client = new Client(CLIENT);
  const timer = setTimeout(closeSession, IDLE_MS);
  timer.unref();
  session = { url, timer, client: client.connect(new StreamableHTTPClientTransport(new URL(url)), { timeout: TIMEOUT_MS }).then(() => client) };
  return session.client;
}

/** Asked too often, it's asked once more a moment later. The same when its session has run out. */
async function askVerdict<T extends z.ZodType>(name: string, args: Record<string, unknown>, answer: T): Promise<z.output<T>> {
  const ask = async () => {
    const client = await openSession(env.perfumesUrl!);
    const result = await client.callTool({ name, arguments: args }, undefined, { timeout: TIMEOUT_MS });
    if (result.isError) throw new Error(`${name} answered with an error.`);
    return answer.parse(result.structuredContent);
  };
  try {
    return await ask();
  } catch (error) {
    closeSession();
    if (error instanceof z.ZodError) throw error;
    if (isBusy(error)) await wait(RETRY_MS);
    try {
      return await ask();
    } catch (again) {
      closeSession();
      throw again;
    }
  }
}

const fragrances = z.object({ result: z.array(z.object({ slug: z.string(), name: z.string(), brand: z.string(), concentration: z.string().nullish(), yearLaunched: z.number().int().nullish() })) });
const profile = z.object({ phases: z.array(z.object({ phase: z.string(), notes: z.array(z.object({ note: z.string(), family: z.string().nullish() })) })) });

const STRENGTHS: Record<string, string> = { Edt: "Eau de toilette", Edp: "Eau de parfum", Parfum: "Parfum", Extrait: "Extrait de parfum", Cologne: "Eau de cologne", PerfumeOil: "Perfume oil" };

/** "Sauvage - 197 - Intense" and "Eros (Intense)": Essence Vault's number and line are written into the name. */
export function readVaultName(written: string): { name: string; number: string | null; intense: boolean } {
  const [first, ...rest] = written.replace(/\((intense)\)/i, " - $1").split(/\s+-\s+/).map((part) => part.trim());
  return { name: first, number: rest.find((part) => /^\d{1,4}$/.test(part)) ?? null, intense: rest.some((part) => /^intense$/i.test(part)) };
}

/** The same perfume in a small bottle isn't another one. */
const isRollerball = (name: string) => /\brollerball\b/i.test(name);

/** Each line is often there twice: Intense as Parfum, which is what the shop calls it, and as an eau de parfum. One of them may have the number or the year. */
function joinTwins(found: FoundPerfume[]): FoundPerfume[] {
  const keyOf = (one: FoundPerfume) => (isVault(one.house) ? `${nameKey(one.name)}|${one.intense}` : one.externalId);
  const groups = Map.groupBy(found, keyOf);
  return [...groups.values()].map((twins) => {
    const best = twins.find((one) => (one.intense ? one.strength === STRENGTHS.Parfum : one.year !== null)) ?? twins[0];
    return { ...best, number: twins.find(({ number }) => number !== null)?.number ?? null, year: best.year ?? twins.find(({ year }) => year !== null)?.year ?? null };
  });
}

async function searchVerdict(query: string): Promise<FoundPerfume[]> {
  const { result } = await askVerdict("search_fragrances", { query, limit: ASKED }, fragrances);
  return joinTwins(
    result.filter(({ name }) => !isRollerball(name)).map(({ slug, name, brand, concentration, yearLaunched }) => ({
      source: "scentverdict",
      externalId: slug,
      house: brand.slice(0, 80),
      strength: STRENGTHS[concentration ?? ""] ?? "",
      year: yearLaunched ?? null,
      ...(isVault(brand) ? readVaultName(name.slice(0, 120)) : { name: name.slice(0, 120), number: null, intense: false }),
    })),
  );
}

async function verdictNotes(slug: string): Promise<FoundDetails | null> {
  const { phases } = await askVerdict("get_scent_profile", { slug }, profile);
  const of = (phase: Phase) => (phases.find((one) => one.phase === phase)?.notes ?? []).map(({ note, family }) => ({ name: note.slice(0, 60), family: family ?? null }));
  const notes = { top: of("top"), heart: of("heart"), base: of("base") };
  return PHASES.some((phase) => notes[phase].length > 0) ? { notes } : null;
}

// Scento ------------------------------------------------------------------------------------------

const scentoSearch = z.object({ detail: z.object({ matches: z.array(z.object({ kind: z.string(), name: z.string(), house: z.string().nullish(), page: z.string() })) }) });
const names = z.array(z.string()).nullish();
const scentoPerfume = z.object({ detail: z.object({ year: z.number().int().nullish(), perfumer: z.string().nullish(), concentration: z.string().nullish(), pyramid: z.object({ top: names, heart: names, base: names }).nullish() }) });

async function askScento<T extends z.ZodType>(path: string, answer: T): Promise<z.output<T>> {
  const get = () => fetch(`${env.scentoUrl}${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: "application/json", "user-agent": "perfume-lookup/1.0" }, cache: "no-store" });
  let response = await get();
  if (response.status === 429) {
    await wait(RETRY_MS);
    response = await get();
  }
  if (!response.ok) throw new Error(`Scento answered ${response.status}.`);
  return answer.parse(await response.json());
}

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
const WITH_STRENGTH = /^(.+?)\s+(eau de parfum|eau de toilette|eau de cologne|extrait de parfum|parfum)$/i;

async function searchScento(query: string): Promise<FoundPerfume[]> {
  const { detail } = await askScento(`/search?${new URLSearchParams({ q: query })}`, scentoSearch);
  return detail.matches.flatMap(({ kind, name, house, page }) => {
    const slug = page.match(/\/perfumes\/([a-z0-9-]+)$/)?.[1];
    if (kind !== "perfume" || !slug) return [];
    const [, short, strength] = name.match(WITH_STRENGTH) ?? [];
    return [{ source: "scento" as const, externalId: slug, name: (short ?? name).slice(0, 120), house: (house ?? "").slice(0, 80), strength: strength ? sentence(strength) : "", year: null, number: null, intense: false }];
  });
}

async function scentoDetails(slug: string): Promise<FoundDetails | null> {
  const { detail } = await askScento(`/perfumes/${encodeURIComponent(slug)}`, scentoPerfume);
  const of = (phase: Phase) => (detail.pyramid?.[phase] ?? []).map((name) => ({ name: name.slice(0, 60), family: null }));
  return { perfumer: detail.perfumer?.slice(0, 120) || undefined, year: detail.year ?? undefined, strength: detail.concentration ? sentence(detail.concentration.slice(0, 40)) : undefined, notes: { top: of("top"), heart: of("heart"), base: of("base") } };
}

// Both --------------------------------------------------------------------------------------------

/** How a strength is typed, for the ones that match to come first. None of these words has to be in a name. */
const TYPED: Record<string, string> = { edt: STRENGTHS.Edt, toilette: STRENGTHS.Edt, edp: STRENGTHS.Edp, parfum: STRENGTHS.Parfum, extrait: STRENGTHS.Extrait, cologne: STRENGTHS.Cologne };
const SMALL = new Set([...Object.keys(TYPED), "eau", "the", "for", "by", "and", "perfume", "intense", "number"]);

/** Both databases always answer something. It's only a find when every word he typed is in it, a typo or two aside. */
export function fits(query: string, { name, house, number }: Pick<FoundPerfume, "name" | "house" | "number">): boolean {
  const there = nameKey(`${name} ${house} ${number ?? ""}`).split(" ");
  const typed = nameKey(query).split(" ").filter((word) => word.length > 2 && !SMALL.has(word));
  if (typed.length === 0) return nameKey(`${name} ${house}`).includes(nameKey(query));
  return typed.every((word) => there.some((other) => other.startsWith(word) || editDistance(word, other) <= typosAllowed(word)));
}

async function trying<T>(what: string, ask: () => Promise<T>): Promise<T | null> {
  try {
    return await ask();
  } catch (error) {
    reportError(`[perfumes] ${what} failed`, error);
    return null;
  }
}

/** What fits the name he typed. null: neither database can be reached now, or both are off. */
export async function findPerfumes(query: string): Promise<FoundPerfume[] | null> {
  const first = env.perfumesUrl ? await trying("searching ScentVerdict", () => searchVerdict(query)) : null;
  const strength = nameKey(query).split(" ").map((word) => TYPED[word]).findLast(Boolean);
  const intense = /\bintense\b/i.test(query);
  const rank = (one: FoundPerfume) => Number(strength !== undefined && one.strength === strength) + Number(intense && one.intense);
  const best = (found: FoundPerfume[]) => found.filter((one) => fits(query, one)).sort((a, b) => rank(b) - rank(a)).slice(0, SHOWN);
  if (first && best(first).length > 0) return best(first);
  const second = env.scentoUrl ? await trying("searching Scento", () => searchScento(query)) : null;
  return second ? best(second) : first && [];
}

type Asked = Pick<FoundPerfume, "source" | "externalId" | "name" | "house" | "strength">;
/** What was read lately, so checking a perfume and then adding it asks once. */
const read = new Map<string, FoundDetails>();
const MOST_KEPT = 100;

/** Its notes, from the database it was found in or else the other. null when neither has them. */
export async function perfumeDetails(found: Asked): Promise<FoundDetails | null> {
  const key = `${found.source}:${found.externalId}`;
  const kept = read.get(key);
  if (kept) return kept;
  const details = await readDetails(found);
  if (details) {
    if (read.size >= MOST_KEPT) read.delete(read.keys().next().value!);
    read.set(key, details);
  }
  return details;
}

async function readDetails(found: Asked): Promise<FoundDetails | null> {
  if (found.source === "scentverdict") {
    const notes = env.perfumesUrl ? await trying("reading ScentVerdict", () => verdictNotes(found.externalId)) : null;
    if (notes || !env.scentoUrl || isVault(found.house)) return notes;
  }
  if (!env.scentoUrl) return null;
  return trying("reading Scento", async () => {
    if (found.source === "scento") return scentoDetails(found.externalId);
    const same = (await searchScento(`${found.name} ${found.house}`)).filter((one) => nameKey(one.name) === nameKey(found.name) && nameKey(one.house) === nameKey(found.house));
    const match = same.find((one) => one.strength === found.strength);
    return match ? scentoDetails(match.externalId) : null;
  });
}

/** Essence Vault's versions of a perfume: the usual one and Intense, by the whole name (Aventus isn't Aventus for Her). */
export async function vaultVersions(name: string): Promise<VaultFound[]> {
  if (!env.perfumesUrl) return [];
  const found: FoundPerfume[] = [];
  for (const line of ["", " Intense"]) found.push(...((await trying("looking for Essence Vault's versions", () => searchVerdict(`${VAULT} ${name}${line}`))) ?? []));
  return joinTwins(found.filter((one) => isVault(one.house) && nameKey(one.name) === nameKey(name)))
    .map(({ name: own, number, intense, strength, externalId }) => ({ name: own, number, intense, strength, externalId }))
    .sort((a, b) => Number(b.intense) - Number(a.intense));
}
