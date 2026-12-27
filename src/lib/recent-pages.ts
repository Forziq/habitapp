// The pages Egor keeps going back to, worked out from when he opened them.

/** score: how many visits it's worth now, where older ones count for less. at: the last one that counted. */
export type Visits = Record<string, { score: number; at: number }>;

const HOUR_MS = 3_600_000;
/** A visit is worth half as much a week later. */
const HALF_LIFE_MS = 7 * 24 * HOUR_MS;
/** Going in and out of a page's records is one visit. */
const SAME_VISIT_MS = HOUR_MS / 6;
/** More than one visit, or it isn't a page he goes back to. */
const ENOUGH = 1.5;

const worth = ({ score, at }: Visits[string], now: number): number => score * 0.5 ** (Math.max(0, now - at) / HALF_LIFE_MS);

export function addVisit(visits: Visits, href: string, now: number): Visits {
  const before = visits[href];
  if (before && now - before.at < SAME_VISIT_MS) return visits;
  return { ...visits, [href]: { score: (before ? worth(before, now) : 0) + 1, at: now } };
}

/** The addresses he goes back to, the most used first. */
export function oftenVisited(visits: Visits, now: number): string[] {
  return Object.entries(visits)
    .map(([href, visit]) => ({ href, worth: worth(visit, now) }))
    .filter((page) => page.worth >= ENOUGH)
    .sort((a, b) => b.worth - a.worth)
    .map(({ href }) => href);
}

/** What was saved, or nothing when it can't be read. */
export function readVisits(saved: string | null): Visits {
  try {
    const visits: unknown = JSON.parse(saved ?? "{}");
    if (typeof visits !== "object" || visits === null) return {};
    return Object.fromEntries(Object.entries(visits).filter(([, visit]) => Number.isFinite(visit?.score) && Number.isFinite(visit?.at)));
  } catch {
    return {};
  }
}
