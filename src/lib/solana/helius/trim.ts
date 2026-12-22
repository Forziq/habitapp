import type { TrimmedTokenBalance, TrimmedTx } from "../types";
import type { RawTransaction } from "./schemas";

type RawBalance = NonNullable<RawTransaction["meta"]["preTokenBalances"]>[number];

function trimBalance(b: RawBalance): TrimmedTokenBalance {
  return {
    accountIndex: b.accountIndex,
    mint: b.mint,
    owner: b.owner ?? null,
    programId: b.programId ?? null,
    amount: b.uiTokenAmount.amount,
    decimals: b.uiTokenAmount.decimals,
  };
}

/** Keeps only what parsing needs; drops logMessages and return data. */
export function trimTransaction(raw: RawTransaction): TrimmedTx {
  const { message, signatures } = raw.transaction;
  const { header } = message;
  const loaded = raw.meta.loadedAddresses ?? { writable: [], readonly: [] };
  const staticCount = message.accountKeys.length;
  const signedWritableEnd = header.numRequiredSignatures - header.numReadonlySignedAccounts;
  const unsignedWritableEnd = staticCount - header.numReadonlyUnsignedAccounts;

  const accountKeys = [
    ...message.accountKeys.map((pubkey, i) => ({
      pubkey,
      signer: i < header.numRequiredSignatures,
      writable: i < header.numRequiredSignatures ? i < signedWritableEnd : i < unsignedWritableEnd,
    })),
    ...loaded.writable.map((pubkey) => ({ pubkey, signer: false, writable: true })),
    ...loaded.readonly.map((pubkey) => ({ pubkey, signer: false, writable: false })),
  ];

  return {
    signature: signatures[0]!,
    slot: raw.slot,
    blockTime: raw.blockTime,
    err: raw.meta.err ?? null,
    fee: String(raw.meta.fee),
    accountKeys,
    loadedAddresses: loaded,
    preBalances: raw.meta.preBalances.map(String),
    postBalances: raw.meta.postBalances.map(String),
    preTokenBalances: (raw.meta.preTokenBalances ?? []).map(trimBalance),
    postTokenBalances: (raw.meta.postTokenBalances ?? []).map(trimBalance),
    instructions: message.instructions,
    innerInstructions: raw.meta.innerInstructions ?? [],
  };
}
