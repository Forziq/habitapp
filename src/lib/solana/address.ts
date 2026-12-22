import { decodeBase58 } from "./parser/base58";

const ADDRESS_BYTES = 32;

/**
 * A public address: 32 bytes in base58. A secret key is 64 bytes and a seed phrase is words, so
 * neither passes. The form checks this before anything is sent, and the server checks it again.
 */
export function isWalletAddress(text: string): boolean {
  if (text.length < 32 || text.length > 44) return false;
  return decodeBase58(text)?.length === ADDRESS_BYTES;
}

/** "J9vi…tXeU", for a token without a name. */
export function shortAddress(address: string): string {
  return address.length <= 9 ? address : `${address.slice(0, 4)}…${address.slice(-4)}`;
}
