// What one point of a futures contract is worth, in dollars. For what a stop would lose.
const POINT_VALUES: Record<string, number> = {
  ES: 50, MES: 5, NQ: 20, MNQ: 2, YM: 5, MYM: 0.5, RTY: 50, M2K: 5,
  GC: 100, MGC: 10, SI: 5000, SIL: 1000, HG: 25_000, MHG: 2500, PL: 50,
  CL: 1000, MCL: 100, NG: 10_000, MNG: 1000, RB: 42_000, HO: 42_000,
  ZB: 1000, UB: 1000, ZN: 1000, TN: 1000, ZF: 1000, ZT: 2000,
  "6E": 125_000, M6E: 12_500, "6B": 62_500, M6B: 6250, "6A": 100_000, M6A: 10_000, "6C": 100_000, "6J": 12_500_000, "6S": 125_000, "6N": 100_000,
  BTC: 5, MBT: 0.1, ETH: 50, MET: 0.1,
};

/** "MES", "MESH7" and "NQ 03-27" are the contract without its month. Null for one that isn't known. */
export function pointValue(instrument: string): number | null {
  const name = instrument.trim().toUpperCase().replace(/^\//, "");
  const root = name.match(/^([A-Z0-9]+?)(?:[FGHJKMNQUVXZ]\d{1,2})?(?=$|[\s\-_.!])/)?.[1];
  return (root && (POINT_VALUES[root] ?? POINT_VALUES[root.replace(/\d!?$/, "")])) || null;
}
