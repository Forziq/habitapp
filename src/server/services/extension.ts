// The link to Egor's Chrome extension (§10): its settings, kept in step both ways, and how his trading
// session is going, which its warnings need.
import { isDeepStrictEqual } from "node:util";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { extensionSettings, solanaPositions, type SolanaPosition } from "@/db/schema";
import { CONFIG_SECTIONS, defaultConfig, extensionConfigSchema, withSection, type ConfigPut, type ConfigSection, type ExtensionConfig, type SectionTimes, type SessionConfig, type StoredConfig } from "@/lib/extension/config";
import { TIME_ZONE } from "@/lib/day";
import { lamportsToSol } from "@/lib/solana/decimal";
import { sumBig } from "@/lib/solana/lamports";
import { invalid } from "./errors";
import { activeWallet } from "./solana-sync";
import { dayEndHour, tradingDay } from "./trading-shared";

const ROW_ID = 1;
const DEFAULT_SESSION_GAP = 120;
const DEFAULT_BREAKEVEN = 1;

export type LoadedConfig = { config: ExtensionConfig; version: number; updatedAt: SectionTimes };

/** The day and the breakeven band are the app's own, so both sides count the same way. */
function sessionConfig(sessionGapMinutes: number): SessionConfig {
  return { timezone: TIME_ZONE, dayStartHour: dayEndHour(), sessionGapMinutes, breakevenPct: Number(activeWallet()?.breakevenPct ?? DEFAULT_BREAKEVEN) };
}

const storedRow = () => getDb().select().from(extensionSettings).where(eq(extensionSettings.id, ROW_ID)).get();

function saveConfig(config: StoredConfig, now: Date, bump: boolean): void {
  getDb()
    .update(extensionSettings)
    .set({ config, updatedAt: now, ...(bump && { version: sql`${extensionSettings.version} + 1` }) })
    .where(eq(extensionSettings.id, ROW_ID))
    .run();
}

function loaded(): LoadedConfig {
  const { config: { updatedAt, ...config }, version } = storedRow()!;
  return { config: { ...config, version }, version, updatedAt };
}

/** The settings, made from the defaults the first time. */
export function extensionConfig(now = new Date()): LoadedConfig {
  const row = storedRow();
  if (!row) {
    getDb().insert(extensionSettings).values({ id: ROW_ID, config: defaultConfig(sessionConfig(DEFAULT_SESSION_GAP), now), updatedAt: now }).run();
    return loaded();
  }
  const session = sessionConfig(row.config.session.sessionGapMinutes);
  if (!isDeepStrictEqual(session, row.config.session)) {
    saveConfig({ ...row.config, session, updatedAt: { ...row.config.updatedAt, session: now.toISOString() } }, now, false);
  }
  return loaded();
}

/** The old journal's pause that ends a session. */
export function setSessionGap(minutes: number, now = new Date()): void {
  extensionConfig(now);
  const { config } = storedRow()!;
  if (config.session.sessionGapMinutes === minutes) return;
  saveConfig({ ...config, session: { ...config.session, sessionGapMinutes: minutes }, updatedAt: { ...config.updatedAt, session: now.toISOString() } }, now, false);
}

/** Takes each section that was saved later than the one here. The session is the app's, so it never comes from the extension. */
export function putExtensionConfig({ sections }: ConfigPut, now = new Date()): LoadedConfig & { accepted: ConfigSection[]; rejected: ConfigSection[] } {
  return getDb().transaction(() => {
    const { updatedAt } = extensionConfig(now);
    let next = storedRow()!.config;
    const accepted: ConfigSection[] = [];
    const rejected: ConfigSection[] = [];
    for (const section of CONFIG_SECTIONS) {
      const sent = sections[section];
      if (!sent) continue;
      if (section === "session" || Date.parse(sent.updatedAt) <= Date.parse(updatedAt[section])) {
        rejected.push(section);
        continue;
      }
      next = withSection(next, section, sent.value);
      next = { ...next, updatedAt: { ...next.updatedAt, [section]: new Date(sent.updatedAt).toISOString() } };
      accepted.push(section);
    }
    const checked = extensionConfigSchema.safeParse({ ...next, version: 1 });
    if (!checked.success) throw invalid(checked.error.issues[0].message);
    if (accepted.length > 0) saveConfig(next, now, true);
    return { ...loaded(), accepted, rejected };
  });
}

/** The extension has just fetched its settings. */
export function recordPull(now = new Date()): void {
  getDb().update(extensionSettings).set({ pulledAt: now }).where(eq(extensionSettings.id, ROW_ID)).run();
}

export function lastPull(): string | null {
  return storedRow()?.pulledAt?.toISOString() ?? null;
}

// The trading session ------------------------------------------------------------------------------

export type SessionState = {
  tradesThisSession: number;
  openPositions: number;
  consecutiveLosses: number;
  lastLossClosedAt: string | null;
  /** The day's closed trades after fees. A decimal string. */
  dayNetSol: string;
};
type SessionTrade = Pick<SolanaPosition, "status" | "outcome" | "openedAt" | "closedAt" | "netPnl">;

/**
 * How trading is going at this moment. A session is a run of entries, each within the gap of the one before;
 * once that long has passed since the last, a new one starts. Breakevens neither end nor lengthen a losing run.
 */
export function sessionState(trades: SessionTrade[], gapMinutes: number, now: Date): SessionState {
  const gap = gapMinutes * 60_000;
  let tradesThisSession = 0;
  let later = now.getTime();
  for (const entry of trades.map((trade) => trade.openedAt.getTime()).sort((a, b) => b - a)) {
    if (later - entry >= gap) break;
    tradesThisSession += 1;
    later = entry;
  }
  const closed = trades.flatMap((trade) => (trade.closedAt ? [{ ...trade, closedAt: trade.closedAt }] : [])).sort((a, b) => b.closedAt.getTime() - a.closedAt.getTime());
  const decided = closed.filter(({ outcome }) => outcome === "win" || outcome === "loss");
  const lastWin = decided.findIndex(({ outcome }) => outcome === "win");
  const today = tradingDay(now);
  return {
    tradesThisSession,
    openPositions: trades.filter((trade) => trade.status === "open").length,
    consecutiveLosses: lastWin === -1 ? decided.length : lastWin,
    lastLossClosedAt: decided.find(({ outcome }) => outcome === "loss")?.closedAt.toISOString() ?? null,
    dayNetSol: lamportsToSol(sumBig(closed.filter((trade) => trade.outcome !== null && tradingDay(trade.closedAt) === today).map((trade) => trade.netPnl))).toFixed(),
  };
}

/** All the extension asks for at once. Reading it counts as a pull. */
export function pullForExtension(now = new Date()): LoadedConfig & { sessionState: SessionState; syncedAt: string | null } {
  return getDb().transaction(() => {
    const config = extensionConfig(now);
    recordPull(now);
    const wallet = activeWallet();
    const positions = wallet
      ? getDb()
          .select({ status: solanaPositions.status, outcome: solanaPositions.outcome, openedAt: solanaPositions.openedAt, closedAt: solanaPositions.closedAt, netPnl: solanaPositions.netPnl })
          .from(solanaPositions)
          .where(eq(solanaPositions.walletId, wallet.id))
          .all()
      : [];
    return { ...config, sessionState: sessionState(positions, config.config.session.sessionGapMinutes, now), syncedAt: wallet?.lastSuccessAt?.toISOString() ?? null };
  });
}
