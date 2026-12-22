import { z } from "zod";

const tokenBalance = z.object({
  accountIndex: z.number().int(),
  mint: z.string(),
  owner: z.string().nullish(),
  programId: z.string().nullish(),
  uiTokenAmount: z.object({ amount: z.string(), decimals: z.number().int() }),
});

const instruction = z.object({
  programIdIndex: z.number().int(),
  accounts: z.array(z.number().int()),
  data: z.string(),
});

const messageHeader = z.object({
  numRequiredSignatures: z.number().int(),
  numReadonlySignedAccounts: z.number().int(),
  numReadonlyUnsignedAccounts: z.number().int(),
});

/** Transaction as returned with encoding "json": keys are plain base58 strings. */
export const rawTransactionSchema = z.object({
  slot: z.number().int(),
  blockTime: z.number().int().nullable(),
  transaction: z.object({
    signatures: z.array(z.string()).min(1),
    message: z.object({
      header: messageHeader,
      accountKeys: z.array(z.string()),
      instructions: z.array(instruction),
    }),
  }),
  meta: z.object({
    err: z.unknown(),
    fee: z.number(),
    preBalances: z.array(z.number()),
    postBalances: z.array(z.number()),
    preTokenBalances: z.array(tokenBalance).nullish(),
    postTokenBalances: z.array(tokenBalance).nullish(),
    innerInstructions: z
      .array(z.object({ index: z.number().int(), instructions: z.array(instruction) }))
      .nullish(),
    loadedAddresses: z
      .object({ writable: z.array(z.string()), readonly: z.array(z.string()) })
      .nullish(),
  }),
});
export type RawTransaction = z.infer<typeof rawTransactionSchema>;

export const transactionsPageSchema = z.object({
  data: z.array(rawTransactionSchema),
  paginationToken: z.string().nullish(),
});

export const signaturesPageSchema = z.object({
  data: z.array(z.object({ signature: z.string(), blockTime: z.number().int().nullable() })),
  paginationToken: z.string().nullish(),
});

const asset = z.object({
  id: z.string(),
  content: z
    .object({
      metadata: z.object({ name: z.string().nullish(), symbol: z.string().nullish() }).nullish(),
      links: z.object({ image: z.string().nullish() }).nullish(),
      files: z.array(z.object({ uri: z.string().nullish(), cdn_uri: z.string().nullish() })).nullish(),
    })
    .nullish(),
  token_info: z
    .object({
      decimals: z.number().int().nullish(),
      supply: z.union([z.number(), z.string()]).nullish(),
    })
    .nullish(),
});
export const assetBatchSchema = z.array(asset.nullable());

export const rpcEnvelopeSchema = z.object({
  result: z.unknown().optional(),
  error: z.object({ code: z.number(), message: z.string() }).optional(),
});
