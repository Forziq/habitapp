// A backup and a list of trades as the old Solana journal exports them, for the made-up wallet of the fixtures.
import { readFileSync } from "node:fs";
import type { TrimmedTx } from "../src/lib/solana/types";
import { WALLET } from "./fixtures/solana/wallet";

export const OLD_WALLET_ID = "11111111-1111-4111-8111-111111111111";
const USER = "22222222-2222-4222-8222-222222222222";
const id = (n: number) => `33333333-3333-4333-8333-${String(n).padStart(12, "0")}`;
const AT = "2026-01-05T20:00:00.000Z";

// Not from fake-solana.ts: Playwright can't load a file that is also a script.
const loadFixture = (name: string) => JSON.parse(readFileSync(`tests/fixtures/solana/${name}.json`, "utf8")) as TrimmedTx;
const mintOf = (name: "buy_curve" | "buy_pumpswap") => loadFixture(name).postTokenBalances.find((balance) => balance.owner === WALLET)!.mint;
/** The trade that closed (0.06 SOL in, 0.07125 out) and the one still open. */
export const CLOSED = { mint: mintOf("buy_curve"), buy: loadFixture("buy_curve").signature, sell: loadFixture("sell_curve").signature };
export const OPEN = { mint: mintOf("buy_pumpswap"), buy: loadFixture("buy_pumpswap").signature };
export const keyIn = (walletId: string, { mint, buy }: { mint: string; buy: string }) => `${walletId}:${mint}:${buy}`;
export const SHOT_IDS = [id(40), id(41)];

const NO_REFLECTION = {
  reviewedAt: AT, updatedAt: AT, grade: null, strategyId: null, emotionId: null, confidence: null, terminal: null, lesson: null, notes: null, planned: null, entryReason: null, confirmation: null, invalidation: null,
  plannedTargetMc: null, plannedTargetPct: null, plannedStopMc: null, plannedStopPct: null, preNotes: null, wentWell: null, wentBadly: null, entryQuality: null, exitQuality: null, wouldChange: null, takeAgain: null, outcomeDriver: null,
};
const RUN = { userId: USER, status: "done", startedAt: AT, finishedAt: AT, model: "old/model", promptVersion: 1, inputHash: "x", droppedCount: 0, error: null, tokensIn: 1, tokensOut: 1, costUsd: "0.0001" };
const FINDINGS = { summary: "A quick exit.", contradictions: [{ claim: "Planned", evidence: "No target was set.", fields: ["a"] }], suggested_mistake_tags: [], suggested_positive_tags: [{ tag: "Waited for it", evidence: "Waited 20 minutes.", fields: ["a"] }], rule_flags: [], questions_for_you: ["What would have kept you in?"], data_gaps: [] };

export function fakeBackup() {
  const closed = keyIn(OLD_WALLET_ID, CLOSED);
  const open = keyIn(OLD_WALLET_ID, OPEN);
  return {
    version: 1,
    createdAt: "2026-01-06T10:00:00.000Z",
    tables: {
      settings: [{ userId: USER, timezone: "Europe/Dublin", dayStartHour: 0, sessionGapMinutes: 90, breakevenPct: "2", dustPct: "1", dustSolLamports: "1000000", autoSyncMinutes: 10 }],
      wallets: [{ id: OLD_WALLET_ID, userId: USER, address: WALLET, label: null, createdAt: AT, activatedAt: AT, historyStart: null as string | null }],
      strategies: [{ id: id(1), userId: USER, name: "Narrative", description: null, archived: false, createdAt: AT }],
      tags: [{ id: id(2), userId: USER, name: "Waited for it", polarity: "positive", archived: false }, { id: id(3), userId: USER, name: "Bought the top", polarity: "mistake", archived: true }],
      emotions: [{ id: id(4), userId: USER, name: "Calm (old)", sort: 1, archived: false }],
      rules: [{ id: id(5), userId: USER, name: "Session limit", description: "Stop when tired.", autoType: "MAX_TRADES_PER_SESSION", threshold: "10", thresholdUnit: null, active: true, archived: false }],
      reflections: [
        { ...NO_REFLECTION, positionKey: closed, userId: USER, grade: "B", strategyId: id(1), emotionId: id(4), confidence: 4, terminal: "padre", lesson: "Let it run", notes: "Sold too early.", planned: true, entryReason: "Volume before the crowd", plannedTargetPct: "100", preNotes: "Small size", takeAgain: false, outcomeDriver: "good_execution" },
        { ...NO_REFLECTION, positionKey: open, userId: USER, notes: "Holding a tenth." },
      ],
      reflection_tags: [{ positionKey: closed, tagId: id(2) }],
      rule_results: [{ positionKey: closed, ruleId: id(5), result: "followed", source: "manual" }],
      screenshots: [
        { id: SHOT_IDS[0], userId: USER, positionKey: closed, kind: "pre_entry", storagePath: `${USER}/${SHOT_IDS[0]}.webp`, bytes: 0, width: 0, height: 0, createdAt: AT },
        { id: SHOT_IDS[1], userId: USER, positionKey: closed, kind: "exit", storagePath: `${USER}/${SHOT_IDS[1]}.webp`, bytes: 0, width: 0, height: 0, createdAt: "2026-01-05T21:00:00.000Z" },
      ],
      corrections: [] as { id: string; walletId: string; type: string; payload: object; note: string | null; createdAt: string; event: { signature: string; eventIndex: number } | null }[],
      daily_reviews: [{ userId: USER, day: "2026-01-05", wentWell: "Two trades only", biggestMistake: null, followedPlan: "partly", repeat: null, avoid: "Late nights", executionGrade: "B", discipline: 4, journal: "Quiet day.", updatedAt: AT }],
      weekly_reviews: [{ userId: USER, weekStart: "2026-01-05", stats: { best: closed }, statsAt: AT, lessons: "Fewer trades", patterns: null, notes: null, createdAt: AT, updatedAt: AT }],
      counterparties: [{ walletId: OLD_WALLET_ID, address: OPEN.mint, label: "Exchange", kind: "deposit" }],
      sol_allocations: [{ event: { signature: loadFixture("deposit").signature, eventIndex: 0 }, positionKey: closed, amount: "1000", method: "manual", createdAt: AT }],
      ai_reviews: [{ ...RUN, positionKey: closed, output: FINDINGS }, { ...RUN, positionKey: open, status: "failed", output: null }],
      ai_daily_reviews: [],
      ai_period_reviews: [{ ...RUN, kind: "week", periodStart: "2026-01-05", trigger: "manual", output: { ...FINDINGS, patterns: [] } }],
    },
  };
}

/** What Export CSV on the old Trades page gives. The fixtures are ten minutes apart, from 10:00. */
export function fakeList(rows: string[][] = [
  ["2026-01-05 10:40:00", "GIGACAT", CLOSED.mint, "closed", "win", "0.007907502", "1.19", "0.003342498", `${CLOSED.buy} ${CLOSED.sell}`],
  ["2026-01-05 10:10:00", "'+UP", OPEN.mint, "open", "", "", "", "0.001", OPEN.buy],
]): string {
  return ["Opened (Europe/Dublin),Token,Mint,Status,Outcome,Net P&L (SOL),Net P&L (EUR),Fees (SOL),Signatures", ...rows.map((row) => row.join(","))].join("\r\n");
}
