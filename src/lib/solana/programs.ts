/**
 * Program and account addresses the parser recognises.
 *
 * Verification:
 * - PUMP_FUN_PROGRAM, PUMPSWAP_PROGRAM, PUMP_FEE_PROGRAM, SYSTEM_PROGRAM, both token programs and the wSOL mint
 *   were checked against the captured fixtures in the old journal: the swap instructions of the real buy/sell
 *   transactions are invoked by exactly these IDs (`parser-swap.test.ts` asserts the venue of each fixture).
 * - Tip accounts: DfXygSm4… (Jito), 4vieeGHP… (Helius Sender) and ste11p7e… (Stellium) each received a round
 *   1,000,000-lamport transfer from the wallet in a fixture. The remaining addresses come from the providers'
 *   published tip-account lists and were NOT re-checked on chain. Landing services not listed here are counted as
 *   platform fee until added.
 */

export const PUMP_FUN_PROGRAM = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";
export const PUMPSWAP_PROGRAM = "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA";
export const PUMP_FEE_PROGRAM = "pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ";

export const SYSTEM_PROGRAM = "11111111111111111111111111111111";
export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
export const WSOL_MINT = "So11111111111111111111111111111111111111112";

/** Base fee per transaction signature, in lamports. */
export const LAMPORTS_PER_SIGNATURE = 5000n;

export const JITO_TIP_ACCOUNTS: ReadonlySet<string> = new Set([
  "96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5",
  "HFqU5x63VTqvQss8hp11i4wVV8bD44PvwucfZ2bU7gRe",
  "Cw8CFyM9FkoMi7K7Crf6HNQqf4uEMzpKw6QNghXLvLkY",
  "ADaUMid9yfUytqMBgopwjb2DTLSokTSzL1zt6iGPaS49",
  "DfXygSm4jCyNCybVYYK6DwvWqjKee8pbDmJGcLWNDXjh",
  "ADuUkR4vqLUMWXxW9gh6D6L8pMSawimctcNZ5pGwDcEt",
  "DttWaMuVvTiduZRnguLF7jNxTgiMBZ1hyAumKUiL2KRL",
  "3AVi9Tg9Uo68tJfuvoKvqKNWKkC5wPdSSdeBnizKZ6jT",
]);

/** Tip accounts of other transaction-landing services that Axiom/Padre route through. */
export const OTHER_TIP_ACCOUNTS: ReadonlySet<string> = new Set([
  // Helius Sender
  "4ACfpUFoaSD9bfPdeu6DBt89gB6ENTeHBXCAi87NhDEE",
  "D2L6yPZ2FmmmTKPgzaMKdhu6EWZcTpLy1Vhx8uvZe7NZ",
  "9bnz4RShgq1hAnLnZbP8kbgBg1kEmcJBYQq3gQbmnSta",
  "5VY91ws6B2hMmBFRsXkoAAdsPHBJwRfBht4DXox3xkwn",
  "2nyhqdwKcJZR2vcqCyrYsaPVdAnFoJjiksCXJ7hfEYgD",
  "2q5pghRs6arqVjRvT5gfgWfWcHWmw1ZuCzphgd5KfWGJ",
  "wyvPkWjVZz1M8fHQnMMCDTQDbkManefNNhweYk5WkcF",
  "3KCKozbAaF75qEU33jtzozcJ29yJuaLJTy2jFdzUY8bT",
  "4vieeGHPYPG2MmyPRcYjdiDmmhN3ww7hsFNap8pVN3Ey",
  "4TQLFNWK8AovT1gFvda5jfw2oJeRMKEmw7aH6MGBJ3or",
  // Stellium
  "ste11p7e2KLYou5bwtt35H7BM6uMdo4pvioGjJXKFcN",
]);

export interface SwapLayout {
  /** Position of the traded token's mint in the instruction's account list. */
  mint: number;
  /** Position of the quote mint, for pools that can quote in something other than SOL. */
  quoteMint?: number;
}

/**
 * Account layouts of swap instructions, keyed by program and the hex of the 8-byte Anchor discriminator. Used to
 * name the mint of a FAILED_SWAP (no balances move) and to spot non-SOL quotes.
 * Verified on the fixtures (the account at `mint` is the traded mint): Pump.fun c2ab1c46… (buy) and 5df6823c…
 * (sell), both mint at 1, as sent by Axiom and Padre today; PumpSwap buy_exact_quote_in and sell (base 3, quote 4).
 * The classic Pump.fun buy/sell/buy_exact_sol_in (mint at 2) and PumpSwap buy come from the IDLs, not re-checked.
 */
export const SWAP_INSTRUCTION_LAYOUTS: Readonly<Record<string, Readonly<Record<string, SwapLayout>>>> = {
  [PUMP_FUN_PROGRAM]: {
    c2ab1c46684d5b2f: { mint: 1 },
    "5df6823ce7e940b2": { mint: 1 },
    "66063d1201daebea": { mint: 2 }, // buy
    "33e685a4017f83ad": { mint: 2 }, // sell
    "38fc74089edfcd5f": { mint: 2 }, // buy_exact_sol_in
  },
  [PUMPSWAP_PROGRAM]: {
    "66063d1201daebea": { mint: 3, quoteMint: 4 }, // buy
    "33e685a4017f83ad": { mint: 3, quoteMint: 4 }, // sell
    c62e1552b4d9e870: { mint: 3, quoteMint: 4 }, // buy_exact_quote_in
  },
};

export function isTipAccount(address: string): boolean {
  return JITO_TIP_ACCOUNTS.has(address) || OTHER_TIP_ACCOUNTS.has(address);
}
