// What every note in a perfume looks like: its picture, its colour and what kind of smell it is. A perfume's colours come from these.
import type { NotePicture } from "./perfume-pictures";
import { nameKey } from "./perfumes";

export const SCENT_FAMILIES = ["citrus", "water", "herbal", "green", "fruity", "floral", "spicy", "sweet", "woody", "resin", "earthy", "musk", "smoke"] as const;
export type ScentFamily = (typeof SCENT_FAMILIES)[number];
export const FAMILY_LABELS: Record<ScentFamily, string> = { citrus: "Citrus", water: "Sea", herbal: "Herbs", green: "Green", fruity: "Fruit", floral: "Flowers", spicy: "Spice", sweet: "Sweet", woody: "Wood", resin: "Amber and resin", earthy: "Earth and moss", musk: "Clean musk", smoke: "Smoke and oud" };

type Drawn = readonly [picture: NotePicture, colour: string, family: ScentFamily];
/** A note as a perfume lists it. family: what the database calls it. */
export type NoteRef = { name: string; family: string | null };
export type NoteLook = { picture: NotePicture; colour: string; family: ScentFamily };

const NOTES: Record<string, Drawn> = {
  // citrus
  "Bergamot": ["slice", "#c9cf3a", "citrus"], "Lemon": ["lemon", "#f2d338", "citrus"], "Lemon Zest": ["lemon", "#f2d338", "citrus"], "Litsea Cubeba": ["lemon", "#dfd45a", "citrus"],
  "Mandarin": ["slice", "#f08a2c", "citrus"], "Grapefruit": ["slice", "#f0906a", "citrus"], "Orange": ["slice", "#ef8f2e", "citrus"], "Blood Orange": ["slice", "#d9502e", "citrus"],
  "Lime": ["lemon", "#a9cc3e", "citrus"], "Yuzu": ["slice", "#e6cf4a", "citrus"], "Petitgrain": ["sprig", "#a4b75c", "citrus"],
  // herbal
  "Mint": ["mint", "#4fc49a", "herbal"], "Artemisia": ["sprig", "#93ab86", "herbal"], "Sage": ["sprig", "#8fae94", "herbal"], "Rosemary": ["needles", "#5f9685", "herbal"],
  "Lavender": ["lavender", "#8d7bd6", "herbal"], "Basil": ["mint", "#6fae58", "herbal"], "Thyme": ["sprig", "#88a372", "herbal"], "Clary Sage": ["sprig", "#9caea6", "herbal"],
  // green
  "Green Notes": ["grass", "#79b356", "green"], "Tea": ["mint", "#a3a35e", "green"], "Violet Leaf": ["broadleaf", "#7ba36a", "green"], "Galbanum": ["grass", "#7f9c48", "green"],
  // fruity
  "Pineapple": ["pineapple", "#f0bf3c", "fruity"], "Apple": ["apple", "#9cc44c", "fruity"], "Black Cherry": ["cherry", "#a3143d", "fruity"], "Sour Cherry": ["cherry", "#d92a4e", "fruity"],
  "Plum": ["plum", "#7a3a78", "fruity"], "Blackcurrant": ["berries", "#5c3a7e", "fruity"], "Date": ["date", "#8a4b26", "fruity"], "Melon": ["slice", "#a8d08a", "fruity"],
  "Red Fruits": ["berries", "#cc3352", "fruity"], "Blackberry": ["berries", "#4a2f66", "fruity"], "Apricot": ["plum", "#f0a35c", "fruity"], "Peach": ["plum", "#f4a98c", "fruity"],
  "Fig": ["plum", "#7d6a86", "fruity"], "Pear": ["apple", "#c3cc62", "fruity"], "Raspberry": ["berries", "#d23a66", "fruity"], "Strawberry": ["berries", "#e2484f", "fruity"],
  "Mango": ["plum", "#f2a83a", "fruity"], "Lychee": ["cherry", "#e78fa0", "fruity"], "Cherry": ["cherry", "#bf1f45", "fruity"],
  // sweet
  "Cherry Liqueur": ["liqueur", "#7c1230", "sweet"], "Almond": ["almond", "#d8b48a", "sweet"], "Vanilla": ["vanilla", "#ecca84", "sweet"], "Tonka Bean": ["beans", "#a9713c", "sweet"],
  "Praline": ["praline", "#b8763f", "sweet"], "Cotton Candy": ["musk", "#f3a9c6", "sweet"], "Coconut": ["nutmeg", "#d9c7ae", "sweet"], "Honey": ["resin", "#e0a02c", "sweet"],
  "Dark Chocolate": ["praline", "#4e2c1e", "sweet"], "Caramel": ["praline", "#c98a3c", "sweet"], "Coffee": ["beans", "#5a3a28", "sweet"], "Cacao": ["praline", "#5f3825", "sweet"],
  "Chocolate": ["praline", "#5f3825", "sweet"], "Licorice": ["anise", "#4a3b40", "sweet"], "Rum": ["liqueur", "#a3602a", "sweet"], "Cognac": ["liqueur", "#b06a2c", "sweet"],
  "Whiskey": ["liqueur", "#b8792f", "sweet"], "Hazelnut": ["almond", "#b58455", "sweet"], "Sugar": ["musk", "#f0d9c4", "sweet"], "Milk": ["musk", "#ebe2d6", "sweet"],
  // spicy
  "Cinnamon": ["sticks", "#c4552a", "spicy"], "Clove": ["clove", "#8c3f2c", "spicy"], "Pepper": ["corns", "#6d6a72", "spicy"], "Sichuan Pepper": ["corns", "#c8473f", "spicy"],
  "Pink Pepper": ["pinkcorns", "#e8758a", "spicy"], "Cardamom": ["cardamom", "#8fae5c", "spicy"], "Nutmeg": ["nutmeg", "#a9663c", "spicy"], "Star Anise": ["anise", "#94492c", "spicy"],
  "Caraway": ["seeds", "#a88a4a", "spicy"], "Cumin": ["seeds", "#b8893a", "spicy"], "Saffron": ["saffron", "#e2572b", "spicy"], "Ginger": ["roots", "#d6a94e", "spicy"],
  "Coriander": ["seeds", "#a9a058", "spicy"], "Juniper Berries": ["corns", "#5d7590", "spicy"], "Allspice": ["corns", "#8f5a3a", "spicy"],
  // floral
  "Rose": ["rose", "#e0668f", "floral"], "Turkish Rose": ["rose", "#d94f7e", "floral"], "Pomarose": ["rose", "#df7f8c", "floral"], "Jasmine": ["jasmine", "#efd9b6", "floral"],
  "Jasmin Sambac": ["jasmine", "#efd9b6", "floral"], "Tuberose": ["tuberose", "#f0cdd2", "floral"], "Mahonial": ["tuberose", "#e9d77e", "floral"],
  "Geranium": ["geranium", "#d9688f", "floral"], "Orchid": ["tuberose", "#b77fc9", "floral"], "Lily of the Valley": ["jasmine", "#dfe8d0", "floral"],
  "Orange Blossom": ["jasmine", "#f2d7a6", "floral"], "Neroli": ["jasmine", "#eedfa2", "floral"], "Ylang-Ylang": ["tuberose", "#ecd05e", "floral"],
  "Iris": ["tuberose", "#a99bd0", "floral"], "Violet": ["geranium", "#8f74c4", "floral"], "Peony": ["rose", "#ec9bb4", "floral"], "Magnolia": ["tuberose", "#f0dfd8", "floral"],
  "Cherry Blossom": ["geranium", "#f3b6c8", "floral"], "Heliotrope": ["geranium", "#b99ad2", "floral"], "Freesia": ["jasmine", "#ecd9ee", "floral"],
  "Hedione": ["molecule", "#e2dca6", "floral"],
  // woody
  "Cedar": ["cedar", "#7e8a5e", "woody"], "Sandalwood": ["log", "#c69a72", "woody"], "Amberwood": ["log", "#c07a3a", "woody"], "Rosewood": ["log", "#a8584a", "woody"],
  "Woody Notes": ["log", "#9a7551", "woody"], "Akigalawood": ["log", "#85603f", "woody"], "Vetiver": ["roots", "#6e8a4e", "woody"], "Iso E Super": ["molecule", "#a9a08c", "woody"],
  "Guaiac Wood": ["log", "#8a6450", "woody"], "Cypress": ["cedar", "#5f7f62", "woody"], "Pine": ["needles", "#4f7f5e", "woody"], "Cedarwood": ["cedar", "#7e8a5e", "woody"],
  "Papyrus": ["grass", "#a59a62", "woody"],
  // earthy
  "Oakmoss": ["moss", "#5e7a48", "earthy"], "Patchouli": ["broadleaf", "#6a5a35", "earthy"],
  // resin
  "Amber": ["amber", "#e0892c", "resin"], "Benzoin": ["resin", "#c9813a", "resin"], "Peru Balsam": ["resin", "#8f4d2a", "resin"], "Myrrh": ["resin", "#a5562f", "resin"],
  "Elemi": ["resin", "#cfc06a", "resin"], "Resins": ["resin", "#b06a2e", "resin"], "Labdanum": ["resin", "#8a4a22", "resin"], "Styrax": ["resin", "#9a5b34", "resin"],
  "Tolu Balsam": ["resin", "#a4622f", "resin"],
  // smoke
  "Oud": ["oud", "#5b3a2c", "smoke"], "Birch": ["birch", "#8d8a86", "smoke"], "Incense": ["incense", "#7f7684", "smoke"], "Tobacco": ["tobacco", "#8a5a2c", "smoke"],
  "Leather": ["birch", "#7a4b34", "smoke"], "Suede": ["birch", "#a98468", "smoke"], "Olibanum": ["incense", "#8b8290", "smoke"],
  // musk
  "Musk": ["musk", "#cbbfd6", "musk"], "Ambroxan": ["molecule", "#8fa9c4", "musk"], "Ambergris": ["ambergris", "#9fb4b8", "musk"], "Cashmeran": ["molecule", "#b79ab8", "musk"],
  "Ambrette": ["seeds", "#c9b7a4", "musk"], "Civet": ["musk", "#a08a6e", "musk"], "Aldehydes": ["molecule", "#bcc6d6", "musk"],
  // water
  "Sea Water": ["waves", "#2f9cc0", "water"], "Salt": ["waves", "#8fbccb", "water"], "Calone": ["waves", "#5fb3c9", "water"],
};

/** What a note without a picture of its own takes: the usual one of its family. */
const USUAL: Record<ScentFamily, readonly [NotePicture, string]> = {
  citrus: ["slice", "#e0b93a"], water: ["waves", "#4fa6c2"], herbal: ["sprig", "#8fae8c"], green: ["grass", "#79b356"], fruity: ["berries", "#cf5a72"], floral: ["jasmine", "#e6b9cc"], spicy: ["seeds", "#b0703a"],
  sweet: ["praline", "#c08a52"], woody: ["log", "#9a7551"], resin: ["resin", "#b06a2e"], earthy: ["moss", "#66704a"], musk: ["musk", "#c3bccb"], smoke: ["incense", "#7f7684"],
};

/** The databases' names for the same families. */
const CALLED: Record<string, ScentFamily> = { gourmand: "sweet", amber: "resin", leather: "smoke", animalic: "musk", synthetic: "musk", powdery: "floral", aquatic: "water", marine: "water", ozonic: "water", aromatic: "herbal", balsamic: "resin", smoky: "smoke", tobacco: "smoke", mossy: "earthy" };

/** Names that are one note when notes are counted. */
const SAME: Record<string, string> = { "Lemon Zest": "Lemon", "Black Cherry": "Cherry", "Sour Cherry": "Cherry", "Turkish Rose": "Rose", "Jasmin Sambac": "Jasmine", "Sichuan Pepper": "Pepper", Cedarwood: "Cedar", Olibanum: "Incense", Cacao: "Chocolate", "Dark Chocolate": "Chocolate", "Blood Orange": "Orange", "Clary Sage": "Sage" };

const BY_KEY = new Map(Object.keys(NOTES).map((name) => [nameKey(name), name]));
/** An apple's blossom doesn't smell of apples. */
const PART_OF_A_PLANT = /\b(blossom|flower|leaf|leaves|accord)$/;

/** The note in the table this is, "Calabrian Bergamot" being bergamot. The longest name in it wins, then the last. */
function drawnAs(name: string): string | null {
  const key = nameKey(name);
  const exact = BY_KEY.get(key);
  if (exact) return exact;
  if (PART_OF_A_PLANT.test(key)) return null;
  const inside = [...BY_KEY.keys()].filter((known) => ` ${key} `.includes(` ${known} `));
  const best = inside.sort((a, b) => b.length - a.length || key.lastIndexOf(b) - key.lastIndexOf(a)).at(0);
  return best ? BY_KEY.get(best)! : null;
}

function familyOf(called: string | null, name: string): ScentFamily {
  const key = nameKey(called ?? "");
  const known = SCENT_FAMILIES.find((family) => family === key) ?? CALLED[key];
  if (known) return known;
  const last = nameKey(name).split(" ").at(-1)!;
  return /^(blossom|flower)s?$/.test(last) ? "floral" : /^(leaf|leaves)$/.test(last) ? "green" : /^woods?$/.test(last) ? "woody" : "musk";
}

export function noteLook({ name, family }: NoteRef): NoteLook {
  const drawn = drawnAs(name);
  if (drawn) {
    const [picture, colour, own] = NOTES[drawn];
    return { picture, colour, family: own };
  }
  const usual = familyOf(family, name);
  return { picture: USUAL[usual][0], colour: USUAL[usual][1], family: usual };
}

/** The name a note is counted under. */
export function countedAs(name: string): string {
  const drawn = drawnAs(name) ?? name;
  return SAME[drawn] ?? drawn;
}
