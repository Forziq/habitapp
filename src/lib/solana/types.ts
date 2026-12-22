/** Provider-neutral shapes. Lamports and raw token amounts are decimal strings (JSON-safe); parsers convert to bigint. */

export interface TrimmedAccountKey {
  pubkey: string;
  signer: boolean;
  writable: boolean;
}

export interface TrimmedTokenBalance {
  accountIndex: number;
  mint: string;
  owner: string | null;
  programId: string | null;
  amount: string;
  decimals: number;
}

export interface TrimmedInstruction {
  programIdIndex: number;
  accounts: number[];
  data: string; // base58
}

export interface TrimmedInnerInstructions {
  index: number;
  instructions: TrimmedInstruction[];
}

export interface TrimmedTx {
  signature: string;
  slot: number;
  blockTime: number | null;
  /** `meta.err` as returned by the node; null when the transaction succeeded. */
  err: unknown;
  fee: string;
  /** Static keys, then loaded writable, then loaded readonly, matching instruction indexes. */
  accountKeys: TrimmedAccountKey[];
  loadedAddresses: { writable: string[]; readonly: string[] };
  preBalances: string[];
  postBalances: string[];
  preTokenBalances: TrimmedTokenBalance[];
  postTokenBalances: TrimmedTokenBalance[];
  instructions: TrimmedInstruction[];
  innerInstructions: TrimmedInnerInstructions[];
}

export interface TokenMeta {
  mint: string;
  symbol: string | null;
  name: string | null;
  image: string | null;
  decimals: number | null;
  supply: string | null;
}

export type SolanaProviderErrorCode = "schema" | "http" | "rpc" | "timeout";

export class SolanaProviderError extends Error {
  constructor(
    readonly code: SolanaProviderErrorCode,
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = "SolanaProviderError";
  }
}
