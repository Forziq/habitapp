// Egor's perfumes (Brain → Media): the shelves they stand on, what he says about them, and how two of them belong together.
import { z } from "zod";

export const SHELVES = ["own", "tried", "owned", "try"] as const;
export type Shelf = (typeof SHELVES)[number];
export const SHELF_LABELS: Record<Shelf, string> = { own: "Own it", tried: "Tried", owned: "Owned it", try: "To try" };

export const PHASES = ["top", "heart", "base"] as const;
export type Phase = (typeof PHASES)[number];
/** What each phase is called on the page, and when it is. Never in hours: nobody knows them. */
export const PHASE_LABELS: Record<Phase, { name: string; when: string }> = {
  top: { name: "Opening", when: "The first minutes" },
  heart: { name: "Heart", when: "Once it settles" },
  base: { name: "Dry-down", when: "What stays on you" },
};

export const FEELS = ["Too sweet", "Too strong", "Faded fast", "Lasts well", "Smells cheap", "Got compliments"] as const;
export const SEASONS = ["Spring", "Summer", "Autumn", "Winter"] as const;
export const OCCASIONS = ["Everyday", "Uni", "Date", "Late night", "Gym", "Special occasion"] as const;
export type Season = (typeof SEASONS)[number];
export const TIMES = ["Day", "Evening"] as const;
export type TimeOfDay = (typeof TIMES)[number];
export const WEARS = [...SEASONS, ...TIMES, ...OCCASIONS] as const;

/** Whether its taps fit a season, a time of day or both. With only seasons tapped it's for all day, with only a time for all year, with neither nobody has said. */
export function suitsWhen(ticks: string[], season: Season | null, time: TimeOfDay | null): boolean {
  const seasons = SEASONS.filter((name) => ticks.includes(name));
  const times = TIMES.filter((name) => ticks.includes(name));
  if (seasons.length + times.length === 0) return season === null && time === null;
  return (season === null || seasons.length === 0 || seasons.includes(season)) && (time === null || times.length === 0 || times.includes(time));
}
/** "winter evenings", "winter", "evenings". */
export const whenWords = (season: Season | null, time: TimeOfDay | null): string => [season?.toLowerCase(), time && (time === "Day" ? "days" : "evenings")].filter(Boolean).join(" ");
/** This blames the bottle, not the smell. */
export const CHEAP: (typeof FEELS)[number] = "Smells cheap";
/** Taps of his own have a name of this length at most. */
export const CHIP_MAX = 24;

type Chipped = { feel: string[]; wear: string[]; wearByClaude: string[] };
/** Every tap there is: the usual ones, then those he or Claude made up, for as long as a perfume has them. */
export function chipsOf(perfumes: Chipped[]): { feel: string[]; wear: string[] } {
  const all = (usual: readonly string[], used: string[]) => [...new Set([...usual, ...used])];
  return { feel: all(FEELS, perfumes.flatMap(({ feel }) => feel)), wear: all(WEARS, perfumes.flatMap(({ wear, wearByClaude }) => [...wear, ...wearByClaude])) };
}

/** Claude says when to wear what stands on these. */
export const WORN_SHELVES = ["own", "try"] as const satisfies readonly Shelf[];
export const isWorn = (shelf: Shelf): boolean => (WORN_SHELVES as readonly Shelf[]).includes(shelf);
export const ADVICE_MAX = 400;
/** One of his ticks Claude isn't sure about. They settle it in a chat. */
export type WearQuestion = { tick: string; text: string };

/** 1: he likes the note, −1: not for him. */
export type Said = 1 | 0 | -1;
export const SAID_WORDS: Record<`${Said}`, string> = { "1": "liked", "0": "no opinion", "-1": "not for you" };
export const nextSaid = (said: Said): Said => (said === 0 ? 1 : said === 1 ? -1 : 0);

export const SHAPE_NAMES = ["column", "square", "slab", "sample", "stopper", "facet", "shoulder", "grenade", "cut", "relief", "orb", "cylinder", "drop", "arch", "waist", "taper", "bar", "bubble", "torso", "bolt"] as const;
export type ShapeName = (typeof SHAPE_NAMES)[number];

/** Six digits and nothing else: these end up in an SVG. */
const colour = z.string().regex(/^#[0-9a-f]{6}$/i, "A colour is #rrggbb.");
/** The real bottle's colours. */
export const perfumeLook = z.strictObject({
  glass: z.tuple([colour, colour]).describe("The glass from top to bottom, in two colours. The same twice when it doesn't change."),
  see: z.number().min(0).max(1).describe("How far you see through the glass: 0 opaque or lacquered, 1 clear."),
  cut: z.number().min(0.1).max(0.9).nullable().default(null).describe("For a two-tone bottle: where the first glass colour ends and the second starts, from 0 (top) to 1 (bottom). Otherwise null."),
  liquid: colour,
  cap: z.tuple([colour, colour]).describe("The cap: its main colour, then the light on it."),
  label: z
    .strictObject({
      fill: colour.nullable().describe("Null when the words are straight on the glass."),
      ink: colour,
      frame: z.boolean().default(false),
      band: z.boolean().default(false).describe("The label goes around the bottle."),
      mark: z.string().regex(/^\d{1,4}$/).nullable().default(null).describe("Up to four digits written on it."),
    })
    .nullable()
    .describe("Null when it has none that shows. Never its name or logo: plain lines stand for the words."),
  stripes: colour.optional().describe("Only for a bottle with stripes around it, like a sailor's shirt: their colour. The glass shows between them."),
});
export type PerfumeLook = z.output<typeof perfumeLook>;

/** The original an Essence Vault bottle has standing beside it, when the original isn't on his shelves. */
export const originalBottle = z.strictObject({
  shape: z.enum(SHAPE_NAMES),
  look: perfumeLook,
  house: z.string().trim().max(80).optional().describe("Who makes the original."),
  strength: z.string().trim().max(40).optional().describe("The original's usual strength, e.g. Eau de parfum."),
});
export type OriginalBottle = z.output<typeof originalBottle>;

export const PLAIN_MAX = 400;

/** What is known about a perfume, as opposed to what Egor thinks of it. */
export const FACTS = ["name", "house", "strength", "year", "perfumer", "family", "number", "top", "heart", "base", "shape", "look"] as const;
export type Fact = (typeof FACTS)[number];
export const FACT_LABELS: Record<Fact, string> = {
  name: "Name", house: "House", strength: "Strength", year: "Came out", perfumer: "Perfumer", family: "Family", number: "Number",
  top: PHASE_LABELS.top.name, heart: PHASE_LABELS.heart.name, base: PHASE_LABELS.base.name, shape: "Bottle shape", look: "Bottle colours",
};
export type FactBy = { by: "owner" | "lookup" | "claude"; /** Where Claude found it. */ source?: string };
export type FactsBy = Partial<Record<Fact, FactBy>>;

export type NoteView = { name: string; /** What kind of smell the database says it is, for a note without a picture of its own. */ family: string | null; said: Said };
export type NotesByPhase = Record<Phase, NoteView[]>;

export const VAULT = "The Essence Vault";
/** Essence Vault makes perfumes inspired by others, in a usual line and a stronger one called Intense. */
export const isVault = (house: string): boolean => /\bessence vault\b/i.test(house);

/** One of Essence Vault's versions the look-up found, which he hasn't added. */
export type VaultFound = { name: string; number: string | null; intense: boolean; strength: string; externalId: string };

/** Set while larp mode is on (perfume-larp.ts), in this browser only. */
export const LARP_COOKIE = "perfume_larp";

export const perfumeHref = (id: number): string => `/brain/perfumes/${id}`;

/** "Sauvage Intense, No. 197". */
export function perfumeTitle({ name, intense, number }: { name: string; intense: boolean; number: string | null }): string {
  return `${name}${intense ? " Intense" : ""}${number ? `, No. ${number}` : ""}`;
}

/** The shop writes this name with its letters mixed up. */
const RESPELT: Record<string, string> = { baracatt: "baccarat" };

/** A name without capitals, accents and punctuation, so the same one written two ways is found. */
export function nameKey(name: string): string {
  const plain = name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  return plain.split(" ").map((word) => RESPELT[word] ?? word).join(" ");
}

type Kin = { id: number | null; name: string; house: string; originalId: number | null };

/** An original and Essence Vault's versions of it. Two strengths of one original aren't: each has a page of its own. */
export function isKin(a: Kin, b: Kin): boolean {
  if (a.id !== null && a.id === b.id) return false;
  if (a.originalId !== null && (a.originalId === b.id || a.originalId === b.originalId)) return true;
  if (b.originalId !== null && b.originalId === a.id) return true;
  return (isVault(a.house) || isVault(b.house)) && nameKey(a.name) === nameKey(b.name);
}

/** "Too sweet": pressing it again takes it back. */
export const toggled = <T>(list: readonly T[], one: T): T[] => (list.includes(one) ? list.filter((other) => other !== one) : [...list, one]);
