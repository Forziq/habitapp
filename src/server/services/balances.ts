// What each account of the journal holds now: a prop firm's or a practice one starts at its size and moves with its closed trades.
import { STAGE_LABELS } from "@/lib/prop-firm";
import type { TradingMode } from "@/lib/trading";
import { listPracticeAccounts } from "./practice";
import { listPropAccounts } from "./prop-firms";

export type AccountBalance = {
  accountId: number;
  name: string;
  currency: string;
  source: "futures" | "forex";
  practice: boolean;
  /** "Evaluation 1", "Funded". */
  stage: string;
  /** Minor units. */
  balance: number;
  /** What it made or lost since the stage started, payouts aside. */
  profit: number;
};

/** The accounts still being traded: practice ones in Paper mode, the latest attempt first, and real ones with a firm's rules in Live. */
export function accountBalances(mode: TradingMode, now = new Date()): AccountBalance[] {
  if (mode === "paper") {
    return listPracticeAccounts(now)
      .filter(({ attempt }) => attempt.endedAt === null)
      .map(({ id, name, currency, source, attempt: { stage } }) => ({ accountId: id, name, currency, source, practice: true, stage: stage.name, balance: stage.status.balance, profit: stage.status.profit }));
  }
  return listPropAccounts(now)
    .filter(({ status }) => status.broken?.rule !== "drawdown")
    .map(({ id, name, currency, source, stage, status }) => ({ accountId: id, name, currency, source, practice: false, stage: STAGE_LABELS[stage], balance: status.balance, profit: status.profit }));
}
