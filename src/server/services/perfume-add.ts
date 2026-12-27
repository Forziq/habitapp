// Adding a perfume the look-up found: its notes and Essence Vault's versions of it are fetched first, then all is saved at once.
import { z } from "zod";
import { getDb } from "@/db/client";
import { isVault, SHELVES, type Shelf } from "@/lib/perfumes";
import { perfumeDetails, vaultVersions } from "@/server/perfume-lookup";
import { parseInput } from "./errors";
import { queueIfNeeded } from "./perfume-describe";
import { addPerfume, type FoundPerfume, type PerfumeInput, type PerfumeView } from "./perfumes";

/** It comes back from the browser or from Claude, so it's checked again. */
export const foundPerfume = z.strictObject({
  source: z.enum(["scentverdict", "scento"]),
  externalId: z.string().regex(/^[a-z0-9-]{1,200}$/),
  name: z.string().min(1).max(120),
  house: z.string().max(80),
  strength: z.string().max(40),
  year: z.number().int().nullable(),
  intense: z.boolean(),
  number: z.string().regex(/^\d{1,4}$/).nullable(),
}) satisfies z.ZodType<FoundPerfume>;

export type FetchedPerfume = Required<Parameters<typeof addPerfume>>[1];

/** What has to be asked for before it can be saved. */
export async function fetchPerfume(input: FoundPerfume): Promise<FetchedPerfume> {
  const found = parseInput(foundPerfume, input);
  const details = await perfumeDetails(found);
  const versions = await vaultVersions(found.name);
  return { ...found, details, vaultFound: isVault(found.house) ? versions.filter(({ intense }) => intense !== found.intense) : versions };
}

export function saveFetched(fetched: FetchedPerfume, shelf: Shelf): PerfumeView {
  const { name, house, strength, year, intense, number } = fetched;
  return getDb().transaction(() => queueIfNeeded(addPerfume({ name, house, strength, year, intense, number, shelf: parseInput(z.enum(SHELVES), shelf) }, fetched).id));
}

/** One neither database knows, as he typed it. Claude finds the rest. */
export const addByHand = (input: PerfumeInput): PerfumeView => getDb().transaction(() => queueIfNeeded(addPerfume(input).id));

export const addFoundPerfume = async (found: FoundPerfume, shelf: Shelf): Promise<PerfumeView> => saveFetched(await fetchPerfume(found), shelf);
