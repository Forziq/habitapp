// What a perfume smells like, for someone who doesn't know the words: worked out from its notes, so it is there at once.
import { countedAs, noteLook, type NoteRef, type ScentFamily } from "./perfume-notes";
import { allNotes, leanOf } from "./perfume-taste";
import type { NotesByPhase, Phase } from "./perfumes";

type Plain = { word: string; /** "It starts …" */ lead: string; /** "…, with …" */ touch: string; like: string };
const PLAIN: Record<ScentFamily, Plain> = {
  citrus: { word: "zesty", lead: "fresh and zesty", touch: "something zesty", like: "like peeling an orange" },
  water: { word: "salty", lead: "cool and salty", touch: "some sea air", like: "like a windy beach" },
  herbal: { word: "herby", lead: "cool and herby", touch: "a few herbs", like: "like rubbing a leaf between your fingers" },
  green: { word: "green", lead: "green and fresh", touch: "something green", like: "like cut grass" },
  fruity: { word: "fruity", lead: "juicy and fruity", touch: "some fruit", like: "like a bowl of ripe fruit" },
  floral: { word: "flowery", lead: "soft and flowery", touch: "some flowers", like: "like a bunch of flowers in the room" },
  spicy: { word: "spicy", lead: "warm and spicy", touch: "some spice", like: "like an open spice drawer" },
  sweet: { word: "sweet", lead: "sweet and creamy", touch: "some sweetness", like: "like dessert" },
  woody: { word: "woody", lead: "dry and woody", touch: "some wood", like: "like pencils or a new shelf" },
  resin: { word: "warm", lead: "warm and a little sticky", touch: "some warmth", like: "like honey and old varnish" },
  earthy: { word: "earthy", lead: "damp and earthy", touch: "some earth", like: "like a forest floor after rain" },
  musk: { word: "clean", lead: "clean and soft", touch: "something clean", like: "like fresh laundry on warm skin" },
  smoke: { word: "smoky", lead: "dark and smoky", touch: "some smoke", like: "like leather and a bonfire" },
};

/** What a note is, where its name doesn't say it. By the name it is counted under. */
const MEANINGS: Record<string, string> = {
  Bergamot: "a bitter, fresh orange, as in Earl Grey tea", Yuzu: "a sharp Japanese lemon", Petitgrain: "the bitter leaves of an orange tree", "Litsea Cubeba": "a lemony spice",
  Neroli: "clean, bitter orange blossom", "Orange Blossom": "sweet white flowers, a bit like honey", Galbanum: "very green, like snapped stems", Artemisia: "a bitter, dry herb", Geranium: "a rose with some mint in it",
  "Ylang-Ylang": "a heavy, creamy yellow flower", Tuberose: "a rich, creamy white flower", Iris: "powdery, like make-up", Heliotrope: "powdery almond and vanilla", Mahonial: "a clean white flower, made in a lab", Pomarose: "a fruity rose, made in a lab", Hedione: "airy jasmine, made in a lab", Freesia: "a light, fresh flower", Orchid: "a soft, sweet flower",
  "Star Anise": "liquorice", Caraway: "the seeds in rye bread", Cardamom: "a cool, sweet spice, as in chai", Coriander: "a lemony spice", Saffron: "a dry spice, close to leather", "Juniper Berries": "gin",
  "Tonka Bean": "vanilla with almond and a bit of tobacco", Praline: "caramelised nuts", Benzoin: "sticky vanilla", Labdanum: "a dark, sweet resin, close to leather", Myrrh: "a bitter church resin", Elemi: "a lemony, peppery resin", "Peru Balsam": "vanilla and cinnamon in syrup", Styrax: "a smoky, sweet resin", "Tolu Balsam": "vanilla cough syrup, in a good way", Resins: "sticky tree sap, warm and sweet", Amber: "warm, sweet and thick, not the stone", Incense: "church smoke",
  Sandalwood: "creamy, soft wood", Amberwood: "dry, warm wood", Rosewood: "wood with some rose", Akigalawood: "peppery wood, made in a lab", "Guaiac Wood": "smoky, sweet wood", "Iso E Super": "smooth, barely there wood, made in a lab", Vetiver: "a dry, earthy root, like cut grass and soil", Papyrus: "dry, papery reeds", Birch: "smoky, like tar and leather", Oud: "a dark, animal-like wood, strong", Patchouli: "damp earth and old wood", Oakmoss: "a damp forest floor",
  Musk: "clean, soft skin", Ambroxan: "warm skin with salt, clean and strong", Ambergris: "salty, sweet skin", Cashmeran: "soft, warm wood, like a jumper", Ambrette: "soft skin with some pear", Aldehydes: "soapy sparkle, like clean sheets", Civet: "warm and animal-like", Calone: "sea spray and melon, made in a lab",
};

const STRENGTHS: [RegExp, string][] = [
  [/extrait/i, "the strongest kind: one spray is plenty"],
  [/^parfum$/i, "very strong: a spray or two"],
  [/eau de parfum/i, "strong: a few sprays"],
  [/eau de toilette/i, "lighter, so you can use more"],
  [/cologne/i, "the lightest kind"],
  [/oil/i, "free of alcohol: it stays close to the skin"],
];
export const strengthInWords = (strength: string): string | null => STRENGTHS.find(([pattern]) => pattern.test(strength))?.[1] ?? null;

/** Its kinds of smell, the strongest first. The first notes count most. */
function familiesOf(notes: readonly NoteRef[]): ScentFamily[] {
  const weights = new Map<ScentFamily, number>();
  notes.forEach((note, i) => {
    const { family } = noteLook(note);
    weights.set(family, (weights.get(family) ?? 0) + 1 / (1 + i * 0.5));
  });
  return [...weights].sort((a, b) => b[1] - a[1]).map(([family]) => family);
}

const MOST_MEANINGS = 6;
const listed = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

export type InWords = {
  /** "Clean, sweet and zesty". */
  short: string;
  /** How it starts, turns and stays. */
  story: string;
  /** When it suits. */
  suits: string;
  meanings: { note: NoteRef; means: string }[];
};

/** Null without notes. */
export function inPlainWords(notes: Record<Phase, readonly NoteRef[]>): InWords | null {
  const all = allNotes(notes);
  if (all.length === 0) return null;
  const phrase = (families: ScentFamily[]) => `${PLAIN[families[0]].lead}${families[1] ? `, with ${PLAIN[families[1]].touch}` : ""}`;
  const [top, heart, base] = [notes.top, notes.heart, notes.base].map(familiesOf);
  const parts: string[] = [];
  if (top.length > 0) parts.push(`It starts ${phrase(top)}.`);
  if (heart.length > 0) parts.push(heart[0] === top[0] ? `It stays ${PLAIN[heart[0]].word} for a while${heart[1] ? `, with ${PLAIN[heart[1]].touch} coming in` : ""}.` : `${top.length > 0 ? "Then it turns" : "It is"} ${phrase(heart)}.`);
  if (base.length > 0) parts.push(`What stays on you is ${phrase(base)}: a bit ${PLAIN[base[0]].like}.`);

  const words = familiesOf([...notes.base, ...notes.heart, ...notes.top]).slice(0, 3).map((family) => PLAIN[family].word);
  const short = listed([...new Set(words)]);
  const [warm, deep] = leanOf(notes as NotesByPhase);
  const suits = warm + deep > 0.75 ? "A warm, heavy one: for cold days and evenings more than for a warm office." : warm + deep < -0.45 ? "A light, fresh one: easy in the day and when it’s warm." : "Neither light nor heavy: it fits most days.";

  const named = new Map(all.map((note) => [countedAs(note.name), note]));
  const meanings = [...named].flatMap(([name, note]) => (MEANINGS[name] ? [{ note: { name, family: note.family }, means: MEANINGS[name] }] : [])).slice(0, MOST_MEANINGS);
  return { short: short.charAt(0).toUpperCase() + short.slice(1), story: parts.join(" "), suits, meanings };
}
