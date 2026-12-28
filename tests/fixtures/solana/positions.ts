import { readFileSync } from "node:fs";
import type { TrimmedTx } from "../../../src/lib/solana/types";
import { WALLET } from "./wallet";

const loadFixture = (name: string) => JSON.parse(readFileSync(`tests/fixtures/solana/${name}.json`, "utf8")) as TrimmedTx;
const mintOf = (name: "buy_curve" | "buy_pumpswap") => loadFixture(name).postTokenBalances.find((balance) => balance.owner === WALLET)!.mint;

/** The trade of the fixtures that closed (0.06 SOL in, 0.07125 out) and the one still open. */
export const CLOSED = { mint: mintOf("buy_curve"), buy: loadFixture("buy_curve").signature };
export const OPEN = { mint: mintOf("buy_pumpswap"), buy: loadFixture("buy_pumpswap").signature };
/** A position's key: the wallet, the token and the first buy. */
export const keyIn = (walletId: string, { mint, buy }: { mint: string; buy: string }) => `${walletId}:${mint}:${buy}`;
