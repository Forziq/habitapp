import { describe, expect, it, vi } from "vitest";
import { HeliusProvider } from "@/lib/solana/helius/client";
import { trimTransaction } from "@/lib/solana/helius/trim";
import { rawTransactionSchema } from "@/lib/solana/helius/schemas";
import { SolanaProviderError } from "@/lib/solana/types";

const rawTx = {
  slot: 100,
  blockTime: 1_700_000_000,
  transaction: {
    signatures: ["sig1"],
    message: {
      header: { numRequiredSignatures: 2, numReadonlySignedAccounts: 1, numReadonlyUnsignedAccounts: 1 },
      accountKeys: ["wallet", "cosigner", "writableAcct", "programAcct"],
      instructions: [{ programIdIndex: 3, accounts: [0, 2, 4], data: "3Bxs" }],
    },
  },
  meta: {
    err: null,
    fee: 5000,
    preBalances: [1_000_000_000, 1, 2, 3, 4],
    postBalances: [900_000_000, 1, 2, 3, 4],
    preTokenBalances: [],
    postTokenBalances: [
      { accountIndex: 2, mint: "mintA", owner: "wallet", programId: "tokenProg", uiTokenAmount: { amount: "12345", decimals: 6, uiAmount: 0.012345 } },
    ],
    innerInstructions: [{ index: 0, instructions: [{ programIdIndex: 3, accounts: [0], data: "abc" }] }],
    loadedAddresses: { writable: ["lutWritable"], readonly: [] },
    logMessages: ["dropped"],
  },
};

function rpcResponse(result: unknown, status = 200) {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: "1", result }), { status });
}

function makeProvider(fetchImpl: typeof fetch) {
  return new HeliusProvider({
    apiKey: "test",
    fetch: fetchImpl,
    sleep: async () => {},
    rpcIntervalMs: 0,
    dasIntervalMs: 0,
  });
}

describe("trimTransaction", () => {
  it("matches the stored raw shape", () => {
    const trimmed = trimTransaction(rawTransactionSchema.parse(rawTx));
    expect(trimmed).toMatchInlineSnapshot(`
      {
        "accountKeys": [
          {
            "pubkey": "wallet",
            "signer": true,
            "writable": true,
          },
          {
            "pubkey": "cosigner",
            "signer": true,
            "writable": false,
          },
          {
            "pubkey": "writableAcct",
            "signer": false,
            "writable": true,
          },
          {
            "pubkey": "programAcct",
            "signer": false,
            "writable": false,
          },
          {
            "pubkey": "lutWritable",
            "signer": false,
            "writable": true,
          },
        ],
        "blockTime": 1700000000,
        "err": null,
        "fee": "5000",
        "innerInstructions": [
          {
            "index": 0,
            "instructions": [
              {
                "accounts": [
                  0,
                ],
                "data": "abc",
                "programIdIndex": 3,
              },
            ],
          },
        ],
        "instructions": [
          {
            "accounts": [
              0,
              2,
              4,
            ],
            "data": "3Bxs",
            "programIdIndex": 3,
          },
        ],
        "loadedAddresses": {
          "readonly": [],
          "writable": [
            "lutWritable",
          ],
        },
        "postBalances": [
          "900000000",
          "1",
          "2",
          "3",
          "4",
        ],
        "postTokenBalances": [
          {
            "accountIndex": 2,
            "amount": "12345",
            "decimals": 6,
            "mint": "mintA",
            "owner": "wallet",
            "programId": "tokenProg",
          },
        ],
        "preBalances": [
          "1000000000",
          "1",
          "2",
          "3",
          "4",
        ],
        "preTokenBalances": [],
        "signature": "sig1",
        "slot": 100,
      }
    `);
  });
});

describe("HeliusProvider", () => {
  it("passes the pagination token through in both directions", async () => {
    const fetchMock = vi.fn(async () => rpcResponse({ data: [rawTx], paginationToken: "next:1" }));
    const page = await makeProvider(fetchMock as unknown as typeof fetch).fetchTransactionsPage({
      address: "wallet",
      order: "asc",
      cursor: "prev:9",
      fromBlockTime: 1000,
      limit: 100,
    });
    expect(page.nextCursor).toBe("next:1");
    expect(page.txs).toHaveLength(1);
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.method).toBe("getTransactionsForAddress");
    expect(body.params[1]).toMatchObject({
      paginationToken: "prev:9",
      sortOrder: "asc",
      transactionDetails: "full",
      filters: { status: "any", blockTime: { gte: 1000 } },
    });
  });

  it("retries a 429 and then succeeds", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("slow down", { status: 429 }))
      .mockResolvedValueOnce(rpcResponse({ data: [], paginationToken: null }));
    const page = await makeProvider(fetchMock as unknown as typeof fetch).fetchTransactionsPage({
      address: "wallet",
      order: "asc",
      limit: 100,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(page).toEqual({ txs: [], nextCursor: null });
  });

  it("gives up after 3 attempts", async () => {
    const fetchMock = vi.fn(async () => new Response("boom", { status: 503 }));
    await expect(
      makeProvider(fetchMock as unknown as typeof fetch).getMintCreationTime("mint"),
    ).rejects.toMatchObject({ code: "http" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("raises a typed error on a schema mismatch", async () => {
    const fetchMock = vi.fn(async () => rpcResponse({ data: [{ slot: "not-a-number" }] }));
    const err = await makeProvider(fetchMock as unknown as typeof fetch)
      .fetchTransactionsPage({ address: "wallet", order: "asc", limit: 100 })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SolanaProviderError);
    expect((err as SolanaProviderError).code).toBe("schema");
  });

  it("maps DAS assets to TokenMeta and skips missing ones", async () => {
    const fetchMock = vi.fn(async () =>
      rpcResponse([
        { id: "mintA", content: { metadata: { name: "A", symbol: "AAA" }, links: { image: "https://img" } }, token_info: { decimals: 6, supply: 1000 } },
        null,
      ]),
    );
    const meta = await makeProvider(fetchMock as unknown as typeof fetch).getTokenMetadata(["mintA", "mintB"]);
    expect(meta).toEqual([
      { mint: "mintA", symbol: "AAA", name: "A", image: "https://img", decimals: 6, supply: "1000" },
    ]);
  });
});
