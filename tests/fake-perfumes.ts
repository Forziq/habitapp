// ScentVerdict's MCP server and Scento's API, as far as the app asks them: names written the way they list them, and an
// answer to every search, whether it fits or not.
import type { IncomingMessage, ServerResponse } from "node:http";

type Listed = { slug: string; name: string; brand: string; concentration: string | null; yearLaunched: number | null; notes?: [top: string, heart: string, base: string] };

const VAULT = "The Essence Vault";
const LISTED: Listed[] = [
  { slug: "dior-sauvage-eau-de-toilette", name: "Sauvage", brand: "Dior", concentration: "Edt", yearLaunched: 2015, notes: ["Bergamot/citrus, Pepper/spicy", "Lavender/herbal, Geranium/floral", "Ambroxan/musk, Cedar/woody"] },
  { slug: "dior-sauvage-eau-de-parfum", name: "Sauvage", brand: "Dior", concentration: "Edp", yearLaunched: 2018, notes: ["Bergamot/citrus", "Sichuan Pepper/spicy, Lavender/herbal, Star Anise/herbal, Nutmeg/spicy", "Ambroxan/musk, Vanilla/gourmand"] },
  { slug: "the-essence-vault-sauvage-eau-de-parfum", name: "Sauvage", brand: VAULT, concentration: "Edp", yearLaunched: 2023, notes: ["Bergamot/citrus, Ambroxan/musk, Elemi/resin", "Pepper/spicy, Lavender/herbal", "Patchouli/earthy, Vanilla/gourmand"] },
  { slug: "the-essence-vault-sauvage-197-eau-de-parfum", name: "Sauvage - 197", brand: VAULT, concentration: "Edp", yearLaunched: null },
  { slug: "the-essence-vault-sauvage-197-intense-eau-de-parfum", name: "Sauvage - 197 - Intense", brand: VAULT, concentration: "Edp", yearLaunched: null },
  { slug: "the-essence-vault-sauvage-197-intense-parfum", name: "Sauvage - 197 - Intense", brand: VAULT, concentration: "Parfum", yearLaunched: null, notes: ["Bergamot/citrus, Star Anise/herbal, Pepper/spicy", "Nutmeg/spicy, Lavender/herbal", "Ambroxan/musk, Vanilla/gourmand, Woody Notes/woody"] },
  { slug: "creed-aventus-eau-de-parfum", name: "Aventus", brand: "Creed", concentration: "Edp", yearLaunched: 2010, notes: ["Bergamot/citrus, Blackcurrant/fruity, Apple/fruity", "Pineapple/fruity, Patchouli/earthy", "Birch/woody, Musk/musk, Oakmoss/woody"] },
  { slug: "creed-aventus-for-her-eau-de-parfum", name: "Aventus for Her", brand: "Creed", concentration: "Edp", yearLaunched: 2016, notes: ["Apple/fruity", "Rose/floral", "Musk/musk"] },
  { slug: "the-essence-vault-aventus-200-eau-de-parfum", name: "Aventus - 200", brand: VAULT, concentration: "Edp", yearLaunched: null, notes: ["Pineapple/fruity", "Birch/woody", "Musk/musk"] },
  { slug: "the-essence-vault-aventus-200-rollerball-eau-de-parfum", name: "Aventus - 200 Rollerball", brand: VAULT, concentration: "Edp", yearLaunched: null },
  { slug: "the-essence-vault-aventus-for-her-75-intense-parfum", name: "Aventus for Her - 75 - Intense", brand: VAULT, concentration: "Parfum", yearLaunched: null, notes: ["Apple/fruity", "Rose/floral", "Musk/musk"] },
  { slug: "the-essence-vault-eros-edp-intense-eau-de-parfum", name: "Eros (Intense)", brand: VAULT, concentration: "Edp", yearLaunched: null, notes: ["Mint/herbal", "Apple/fruity", "Vanilla/gourmand"] },
  { slug: "mugler-angel-eau-de-parfum", name: "Angel", brand: "Mugler", concentration: "Edp", yearLaunched: 1992, notes: ["Cotton Candy/gourmand, Coconut/fruity", "Honey/gourmand, Red Fruits/fruity", "Patchouli/earthy, Dark Chocolate/gourmand"] },
  { slug: "lattafa-khamrah-eau-de-parfum", name: "Khamrah", brand: "Lattafa", concentration: "Edp", yearLaunched: 2022, notes: ["Cinnamon/spicy, Nutmeg/spicy", "Date/fruity, Praline/gourmand", "Vanilla/gourmand, Tonka Bean/gourmand"] },
  // It is here without notes, and Scento has them.
  { slug: "example-quiet-paper-eau-de-parfum", name: "Quiet Paper", brand: "Example House", concentration: "Edp", yearLaunched: 2020 },
];

const wordsOf = (text: string) => text.toLowerCase().match(/[a-z0-9]+/g) ?? [];

function search(query: string, limit: number) {
  const asked = wordsOf(query);
  const score = ({ name, brand }: Listed) => asked.filter((word) => wordsOf(`${name} ${brand}`).some((other) => other.slice(0, 5) === word.slice(0, 5))).length;
  return LISTED.toSorted((a, b) => score(b) - score(a)).slice(0, limit).map(({ slug, name, brand, concentration, yearLaunched }) => ({ slug, name, brand, concentration, yearLaunched, url: `https://example.com/${slug}` }));
}

function profile(slug: string) {
  const notes = LISTED.find((one) => one.slug === slug)?.notes;
  const phases = ["top", "heart", "base"].map((phase, i) => ({ phase, notes: (notes?.[i] ?? "").split(", ").filter(Boolean).map((written) => written.split("/")).map(([note, family]) => ({ note, slug: note.toLowerCase(), family, substantivityHours: 4, volatilityClass: null })) }));
  return { name: null, slug, phases: phases.filter((phase) => phase.notes.length > 0), longestLastingNoteHours: null, url: null, notFound: null, error: null };
}

const scento = {
  search: (query: string) => ({ detail: { query, kind: "any", matches: /quiet|cedar/i.test(query) ? [
    { kind: "perfume", name: "Quiet Paper Eau de Parfum", house: "Example House", family: "Wood & Root", page: "https://www.scento.com/perfumes/quiet-paper" },
    { kind: "perfume", name: "Cedar Lane Extrait de Parfum", house: "Example House", family: "Wood & Root", page: "https://www.scento.com/perfumes/cedar-lane" },
  ] : [{ kind: "note", name: "Musk", house: null, page: "https://www.scento.com/note/musk" }] } }),
  perfume: { detail: { name: "Quiet Paper", house: "Example House", year: null, perfumer: "A. Perfumer", concentration: "eau de parfum", pyramid: { top: ["Bergamot"], heart: ["Iris"], base: ["Cedar", "Musk"] } } },
};

async function bodyOf(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString()) as { id?: number; method: string; params?: { name: string; protocolVersion: string; arguments: { query: string; limit?: number; slug: string } } };
}

/** Answers what is for one of the two, and says whether it was. */
export async function servePerfumes(request: IncomingMessage, response: ServerResponse): Promise<boolean> {
  const url = new URL(request.url ?? "", "http://localhost");
  const send = (body: unknown, headers = {}) => response.writeHead(200, { "Content-Type": "application/json", ...headers }).end(JSON.stringify(body));
  if (url.pathname === "/scento/search") send(scento.search(url.searchParams.get("q") ?? ""));
  else if (url.pathname.startsWith("/scento/perfumes/")) send(scento.perfume);
  else if (url.pathname !== "/perfumes/mcp") return false;
  else if (request.method !== "POST") response.writeHead(request.method === "DELETE" ? 200 : 405).end();
  else {
    const { id, method, params } = await bodyOf(request);
    const answer = (result: unknown) => send({ jsonrpc: "2.0", id, result }, { "Mcp-Session-Id": "fake" });
    if (id === undefined) response.writeHead(202).end();
    else if (method === "initialize") answer({ protocolVersion: params!.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "fake", version: "1" } });
    else {
      const { query, limit, slug } = params!.arguments;
      const found = params!.name === "search_fragrances" ? { result: search(query, limit ?? 8) } : profile(slug);
      answer({ content: [{ type: "text", text: JSON.stringify(found) }], structuredContent: found });
    }
  }
  return true;
}
