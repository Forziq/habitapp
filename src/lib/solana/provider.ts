import type { TokenMeta, TrimmedTx } from "./types";

export interface FetchTransactionsPageArgs {
  address: string;
  order: "asc";
  fromBlockTime?: number; // unix seconds
  cursor?: string;
  limit: number; // ≤100
}

export interface WalletDataProvider {
  fetchTransactionsPage(
    args: FetchTransactionsPageArgs,
  ): Promise<{ txs: TrimmedTx[]; nextCursor: string | null }>;
  getTokenMetadata(mints: string[]): Promise<TokenMeta[]>;
  /** blockTime of the mint's first transaction, or null if unknown. */
  getMintCreationTime(mint: string): Promise<number | null>;
}

export type { TokenMeta, TrimmedTx } from "./types";
export { SolanaProviderError } from "./types";
