// The Solana wallet of the fixtures, served the way Helius and Coinbase do: from memory in vitest and
// the demo data, and as a server for the browser tests: tsx tests/fake-solana.ts <port>
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { pathToFileURL } from "node:url";
import type { FetchTransactionsPageArgs, WalletDataProvider } from "../src/lib/solana/provider";
import type { TokenMeta, TrimmedTx } from "../src/lib/solana/types";
import type { Candle, RateProvider } from "../src/server/sol-rates";
import type { SyncDeps } from "../src/server/services/solana-sync";
import { serveMedia } from "./fake-media";
import { servePerfumes } from "./fake-perfumes";
import { fakeFx, FX_PATH } from "./fake-fx";
import { fakeMassive } from "./fake-massive";
import { fakeNews, NEWS_PATH } from "./fake-news";
import { fakeTrack17 } from "./fake-track17";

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
    /** One name for every token, in place of the start of its address. */
    private readonly symbol?: string,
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
    return mints.map((mint) => ({ mint, symbol: this.symbol ?? `T${mint.slice(0, 3)}`, name: `Token ${mint.slice(0, 3)}`, image: null, decimals: 6, supply: "1000000000000000" }));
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

// As a server --------------------------------------------------------------------------------------

/** A stored transaction the way the RPC sends it. */
function rawTransaction(tx: TrimmedTx) {
  const loaded = tx.loadedAddresses.writable.length + tx.loadedAddresses.readonly.length;
  const keys = tx.accountKeys.slice(0, tx.accountKeys.length - loaded);
  const balances = (list: TrimmedTx["preTokenBalances"]) => list.map(({ amount, decimals, ...rest }) => ({ ...rest, uiTokenAmount: { amount, decimals } }));
  return {
    slot: tx.slot,
    blockTime: tx.blockTime,
    transaction: {
      signatures: [tx.signature],
      message: {
        header: {
          numRequiredSignatures: keys.filter((key) => key.signer).length,
          numReadonlySignedAccounts: keys.filter((key) => key.signer && !key.writable).length,
          numReadonlyUnsignedAccounts: keys.filter((key) => !key.signer && !key.writable).length,
        },
        accountKeys: keys.map((key) => key.pubkey),
        instructions: tx.instructions,
      },
    },
    meta: {
      err: tx.err,
      fee: Number(tx.fee),
      preBalances: tx.preBalances.map(Number),
      postBalances: tx.postBalances.map(Number),
      preTokenBalances: balances(tx.preTokenBalances),
      postTokenBalances: balances(tx.postTokenBalances),
      innerInstructions: tx.innerInstructions,
      loadedAddresses: tx.loadedAddresses,
    },
  };
}

async function bodyOf(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString()) as { method: string; params: never };
}

/** POST answers as Helius does, GET as Coinbase's candles. The week's news, the exchange rates, parcels and the media and perfume databases are here too, to save a server. */
function serve(port: number) {
  const provider = new FakeProvider(fixtureTxs(), 100);
  const rates = new FakeRates();
  createServer(async (request, response) => {
    const send = (body: unknown) => response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(body));
    if (request.method === "GET" && request.url === NEWS_PATH) return send(fakeNews());
    if (request.method === "GET" && request.url === FX_PATH) return send(fakeFx());
    const market = fakeMassive(new URL(request.url!, "http://localhost"));
    if (market) return response.writeHead(market.status, { "Content-Type": "application/json" }).end(JSON.stringify(market.body));
    if ((await serveMedia(request, response)) || (await servePerfumes(request, response))) return;
    if (request.method === "GET") {
      const { searchParams } = new URL(request.url!, "http://localhost");
      const [from, to] = ["start", "end"].map((name) => new Date(searchParams.get(name) ?? NOW));
      return send((await rates.candles(from, to)).map(({ at, close }) => [at.getTime() / 1000, 149, 151, 150, Number(close), 1]));
    }
    const body = await bodyOf(request);
    const parcels = fakeTrack17(new URL(request.url!, "http://localhost"), body);
    if (parcels) return send(parcels);
    const { method, params } = body;
    if (method === "getAssetBatch") {
      const tokens = await provider.getTokenMetadata((params as { ids: string[] }).ids);
      return send({ result: tokens.map(({ mint, symbol, name, decimals, supply }) => ({ id: mint, content: { metadata: { name, symbol } }, token_info: { decimals, supply } })) });
    }
    const [address, options] = params as [string, { transactionDetails: string; filters?: { blockTime?: { gte: number } } }];
    if (options.transactionDetails === "signatures") return send({ result: { data: [{ signature: "first", blockTime: await provider.getMintCreationTime() }] } });
    const { txs } = await provider.fetchTransactionsPage({ address, order: "asc", limit: 100, fromBlockTime: options.filters?.blockTime?.gte });
    return send({ result: { data: txs.map(rawTransaction), paginationToken: null } });
  }).listen(port);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) serve(Number(process.argv[2]));
