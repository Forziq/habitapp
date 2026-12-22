import type { TrimmedTx } from "../types";
import { walletIndex } from "./balances";
import { classifyTransaction } from "./classify";
import { PARSER_VERSION } from "./event";
import { trimmedTxSchema } from "./schema";
import type { ParsedEvent } from "./types";

export { PARSER_VERSION };
export { walletSolChange } from "./balances";
export { solEffect } from "./event";
export type { EventKind, ParsedEvent, Venue } from "./types";

/** Values of `raw_transactions.parse_status` a parse can produce. */
export type ParseStatus = "ok" | "unsupported" | "failed";

export interface ParseResult {
  status: ParseStatus;
  /** Set when `status` is `failed`; stored as `parse_error`. */
  error: string | null;
  events: ParsedEvent[];
}

const failed = (error: string): ParseResult => ({ status: "failed", error, events: [] });

/**
 * Parses one stored transaction from the point of view of `walletAddress`. Never throws: malformed input or an
 * unexpected error gives `status: "failed"` with the message. A transaction with an UNSUPPORTED event is
 * `unsupported`; its events are still returned so they can be stored.
 */
export function parseTransaction(input: unknown, walletAddress: string): ParseResult {
  try {
    const checked = trimmedTxSchema.safeParse(input);
    if (!checked.success) {
      const issue = checked.error.issues[0];
      return failed(`malformed transaction: ${issue ? `${issue.path.join(".") || "(root)"}: ${issue.message}` : "invalid"}`);
    }
    const tx = input as TrimmedTx;
    if (walletIndex(tx, walletAddress) < 0) return failed("wallet is not part of the transaction");

    const events = classifyTransaction(tx, walletAddress).map((e, i) => ({ ...e, eventIndex: i }));
    return { status: events.some((e) => e.kind === "UNSUPPORTED") ? "unsupported" : "ok", error: null, events };
  } catch (err) {
    return failed(err instanceof Error ? err.message : String(err));
  }
}
