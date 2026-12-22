// The Solana wallet of the fixtures, served from memory the way Helius does. No network.
import { readFileSync } from "node:fs";
import type { FetchTransactionsPageArgs, WalletDataProvider } from "@/lib/solana/provider";
import type { TokenMeta, TrimmedTx } from "@/lib/solana/types";
import type { Candle, RateProvider } from "@/server/sol-rates";
import type { SyncDeps } from "@/server/services/solana-sync";

export const FIXTURE_NAMES = ["deposit", "buy_pumpswap", "sell_pumpswap", "rent_reclaim", "buy_curve", "failed_swap", "sell_curve"] as const;
export const loadFixture = (name: (typeof FIXTURE_NAMES)[number]) => JSON.parse(readFileSync(`tests/fixtures/solana/${name}.json`, "utf8")) as TrimmedTx;
export const fixtureTxs = (): TrimmedTx[] => FIXTURE_NAMES.map(loadFixture);
/** The fixtures are ten minutes apart, from 10:00 on 5 January 2026. */
export const NOW = new Date("2026-01-06T12:00:00Z");

export class FakeProvider implements WalletDataProvider {
  calls: FetchTransactionsPageArgs[] = [];
  /** Throw this on the nth page, from 1. */
  failOn = new Map<number, Error>();
  /** Awaited at the start of every page. */
  gate: Promise<void> | null = null;
  metadataError: Error | null = null;

  constructor(
    public txs: TrimmedTx[] = fixtureTxs(),
    public pageSize = 3,
  ) {}

  async fetchTransactionsPage(args: FetchTransactionsPageArgs) {
    this.calls.push(args);
    await this.gate;
    const error = this.failOn.get(this.calls.length);
    if (error) throw error;
    const sorted = this.txs.filter((tx) => tx.blockTime! >= (args.fromBlockTime ?? 0)).sort((a, b) => a.blockTime! - b.blockTime! || a.slot - b.slot);
    const start = args.cursor ? Number(args.cursor) : 0;
    const end = start + Math.min(args.limit, this.pageSize);
    return { txs: sorted.slice(start, end), nextCursor: end < sorted.length ? String(end) : null };
  }

  async getTokenMetadata(mints: string[]): Promise<TokenMeta[]> {
    if (this.metadataError) throw this.metadataError;
    return mints.map((mint) => ({ mint, symbol: `T${mint.slice(0, 3)}`, name: `Token ${mint.slice(0, 3)}`, image: null, decimals: 6, supply: "1000000000000000" }));
  }

  async getMintCreationTime(): Promise<number | null> {
    return 1_767_600_000;
  }
}

/** €150 for one SOL, every minute asked for. */
export class FakeRates implements RateProvider {
  calls = 0;
  async candles(from: Date, to: Date): Promise<Candle[]> {
    this.calls += 1;
    const minutes = Math.round((to.getTime() - from.getTime()) / 60_000);
    return Array.from({ length: minutes + 1 }, (_, i) => ({ at: new Date(from.getTime() + i * 60_000), close: "150" }));
  }
}

export const fakeDeps = (provider: WalletDataProvider, rates: RateProvider = new FakeRates(), now = NOW): SyncDeps => ({ provider, rates, now: () => now, pause: async () => {} });
