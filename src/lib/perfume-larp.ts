// Larp mode: Essence Vault's perfumes pass for their originals, in the cabinet and on their own pages. Only what is shown
// changes: his stars, line, taps and notes stay the real one's, and so does everything that is saved.
import { besideOf } from "./perfume-shapes";
import type { GoesBy } from "./perfume-taste";
import { type NotesByPhase, type OriginalBottle, type PerfumeLook, type ShapeName, type VaultFound, type WearQuestion } from "./perfumes";

type Shown = {
  id: number; title: string; name: string; house: string; strength: string; year: number | null; perfumer: string; vault: boolean; intense: boolean; number: string | null;
  originalId: number | null; originalBottle: OriginalBottle | null; goesBy?: GoesBy; wearAdvice?: string; wearQuestion?: WearQuestion | null; shape: ShapeName | null; look: PerfumeLook | null; notes: NotesByPhase; vaultFound: VaultFound[];
};

/** Every perfume as larp mode shows it. An original just loses the mention of its copies. */
export function larp<T extends Shown>(all: T[]): T[] {
  return all.map((perfume) => {
    // What counts for his taste stays as it is. Only what may name the copy goes: the line under the stars and Claude's advice.
    const taste = perfume.goesBy && { goesBy: { ...perfume.goesBy, other: null, cheap: false }, wearAdvice: "", wearQuestion: null };
    if (!perfume.vault) return { ...perfume, ...taste, vaultFound: [] };
    // His own original if it's on his shelves, else what Claude found out about it.
    const original = all.find(({ id }) => id === perfume.originalId);
    const bottle = besideOf(perfume, all)!;
    return {
      ...perfume,
      ...taste,
      name: original?.name ?? perfume.name,
      title: original?.title ?? perfume.name,
      house: original?.house ?? perfume.originalBottle?.house ?? "",
      strength: original?.strength ?? perfume.originalBottle?.strength ?? "",
      year: original?.year ?? null,
      perfumer: original?.perfumer ?? "",
      shape: bottle.shape,
      look: bottle.look as T["look"],
      vault: false, intense: false, number: null, originalId: null, originalBottle: null, vaultFound: [],
    };
  });
}
