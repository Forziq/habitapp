import { z } from "zod";

const uint = z.string().regex(/^\d+$/, "expected an unsigned integer string");
const index = z.number().int().nonnegative();

const tokenBalance = z.object({
  accountIndex: index,
  mint: z.string().min(1),
  owner: z.string().nullable(),
  programId: z.string().nullable(),
  amount: uint,
  decimals: z.number().int().nonnegative(),
});

const instruction = z.object({ programIdIndex: index, accounts: z.array(index), data: z.string() });

/** Shape check for a stored `TrimmedTx` before parsing; raw rows come back from the database as untyped JSON. */
export const trimmedTxSchema = z
  .object({
    signature: z.string().min(1),
    slot: z.number().int().nonnegative(),
    blockTime: z.number().int().nullable(),
    err: z.unknown(),
    fee: uint,
    accountKeys: z.array(z.object({ pubkey: z.string().min(1), signer: z.boolean(), writable: z.boolean() })).min(1),
    loadedAddresses: z.object({ writable: z.array(z.string()), readonly: z.array(z.string()) }),
    preBalances: z.array(uint),
    postBalances: z.array(uint),
    preTokenBalances: z.array(tokenBalance),
    postTokenBalances: z.array(tokenBalance),
    instructions: z.array(instruction),
    innerInstructions: z.array(z.object({ index, instructions: z.array(instruction) })),
  })
  .refine((tx) => tx.preBalances.length === tx.accountKeys.length && tx.postBalances.length === tx.accountKeys.length, {
    message: "balance lists do not match the account keys",
  });
