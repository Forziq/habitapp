import type { z } from "zod";
import type { FetchTransactionsPageArgs, WalletDataProvider } from "../provider";
import { SolanaProviderError, type TokenMeta, type TrimmedTx } from "../types";
import {
  assetBatchSchema,
  rpcEnvelopeSchema,
  signaturesPageSchema,
  transactionsPageSchema,
} from "./schemas";
import { trimTransaction } from "./trim";

const MAX_ATTEMPTS = 3;
const DAS_BATCH = 1000;

export interface HeliusClientOptions {
  apiKey: string;
  /** Where the RPC answers. Only the tests change it. */
  url?: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** Minimum spacing between requests, per bucket. Defaults keep us at ≤8 RPC/s and ≤2 DAS/s. */
  rpcIntervalMs?: number;
  dasIntervalMs?: number;
  timeoutMs?: number;
  backoffBaseMs?: number;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Serialises calls and spaces their start times by at least `intervalMs`. */
class Throttle {
  private next = 0;
  constructor(
    private readonly intervalMs: number,
    private readonly sleep: (ms: number) => Promise<void>,
  ) {}
  async wait(): Promise<void> {
    const now = Date.now();
    const start = Math.max(now, this.next);
    this.next = start + this.intervalMs;
    if (start > now) await this.sleep(start - now);
  }
}

export class HeliusProvider implements WalletDataProvider {
  private readonly url: string;
  private readonly doFetch: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly rpc: Throttle;
  private readonly das: Throttle;
  private readonly timeoutMs: number;
  private readonly backoffBaseMs: number;

  constructor(opts: HeliusClientOptions) {
    this.url = `${opts.url ?? "https://mainnet.helius-rpc.com/"}?api-key=${encodeURIComponent(opts.apiKey)}`;
    this.doFetch = opts.fetch ?? fetch;
    this.sleep = opts.sleep ?? defaultSleep;
    this.rpc = new Throttle(opts.rpcIntervalMs ?? 125, this.sleep);
    this.das = new Throttle(opts.dasIntervalMs ?? 500, this.sleep);
    this.timeoutMs = opts.timeoutMs ?? 15_000;
    this.backoffBaseMs = opts.backoffBaseMs ?? 500;
  }

  async fetchTransactionsPage(
    args: FetchTransactionsPageArgs,
  ): Promise<{ txs: TrimmedTx[]; nextCursor: string | null }> {
    const options = {
      transactionDetails: "full",
      sortOrder: args.order,
      limit: Math.min(args.limit, 100),
      encoding: "json",
      maxSupportedTransactionVersion: 1,
      ...(args.cursor ? { paginationToken: args.cursor } : {}),
      filters: {
        status: "any",
        // "all" so closed-account (rent reclaim) transactions are included, not only balance changes.
        tokenAccounts: "all",
        ...(args.fromBlockTime !== undefined ? { blockTime: { gte: args.fromBlockTime } } : {}),
      },
    };
    const page = await this.call("rpc", "getTransactionsForAddress", [args.address, options], transactionsPageSchema);
    return { txs: page.data.map(trimTransaction), nextCursor: page.paginationToken ?? null };
  }

  async getTokenMetadata(mints: string[]): Promise<TokenMeta[]> {
    const out: TokenMeta[] = [];
    for (let i = 0; i < mints.length; i += DAS_BATCH) {
      const ids = mints.slice(i, i + DAS_BATCH);
      const assets = await this.call("das", "getAssetBatch", { ids }, assetBatchSchema);
      for (const a of assets) {
        if (!a) continue;
        const file = a.content?.files?.[0];
        out.push({
          mint: a.id,
          symbol: a.content?.metadata?.symbol ?? null,
          name: a.content?.metadata?.name ?? null,
          image: a.content?.links?.image ?? file?.cdn_uri ?? file?.uri ?? null,
          decimals: a.token_info?.decimals ?? null,
          supply: a.token_info?.supply != null ? String(a.token_info.supply) : null,
        });
      }
    }
    return out;
  }

  async getMintCreationTime(mint: string): Promise<number | null> {
    const page = await this.call(
      "rpc",
      "getTransactionsForAddress",
      [mint, { transactionDetails: "signatures", sortOrder: "asc", limit: 1 }],
      signaturesPageSchema,
    );
    return page.data[0]?.blockTime ?? null;
  }

  private async call<S extends z.ZodType>(
    bucket: "rpc" | "das",
    method: string,
    params: unknown,
    schema: S,
  ): Promise<z.infer<S>> {
    const body = JSON.stringify({ jsonrpc: "2.0", id: "1", method, params });
    const json = await this.post(bucket, body);
    const envelope = rpcEnvelopeSchema.safeParse(json);
    if (!envelope.success) throw new SolanaProviderError("schema", `${method}: malformed JSON-RPC envelope`, envelope.error);
    if (envelope.data.error) {
      throw new SolanaProviderError("rpc", `${method}: ${envelope.data.error.code} ${envelope.data.error.message}`);
    }
    const parsed = schema.safeParse(envelope.data.result);
    if (!parsed.success) throw new SolanaProviderError("schema", `${method}: unexpected response shape`, parsed.error);
    return parsed.data;
  }

  /** POST with jittered exponential backoff on 429, 5xx and timeouts (3 attempts). */
  private async post(bucket: "rpc" | "das", body: string): Promise<unknown> {
    const throttle = bucket === "rpc" ? this.rpc : this.das;
    let lastError: SolanaProviderError | undefined;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      if (attempt > 0) {
        await this.sleep(this.backoffBaseMs * 2 ** (attempt - 1) * (0.5 + Math.random() * 0.5));
      }
      await throttle.wait();
      try {
        const res = await this.doFetch(this.url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body,
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (res.status === 429 || res.status >= 500) {
          lastError = new SolanaProviderError("http", `Helius responded ${res.status}`);
          continue;
        }
        if (!res.ok) throw new SolanaProviderError("http", `Helius responded ${res.status}`);
        return await res.json();
      } catch (e) {
        if (e instanceof SolanaProviderError) throw e;
        if (e instanceof DOMException && (e.name === "TimeoutError" || e.name === "AbortError")) {
          lastError = new SolanaProviderError("timeout", `Helius request timed out after ${this.timeoutMs} ms`, e);
          continue;
        }
        lastError = new SolanaProviderError("http", "Helius request failed", e);
      }
    }
    throw lastError ?? new SolanaProviderError("http", "Helius request failed");
  }
}
