// What his bottles leave open: the times and occasions he owns nothing good for.
import { SEASONS, type Shelf } from "./perfumes";

type Worn = { title: string; shelf: Shelf; rating: number | null; wear: string[]; wearByClaude: string[] };
/** badly: what he owns for it and rates under three stars, or not at all. toTry: what waits on To try and would do. */
export type Gap = { when: string; badly: string[]; toTry: string[] };

/** From this many stars a bottle is good enough for what he wears it for. */
const GOOD = 3;
type Time = "Day" | "Evening";
type When = { when: string; suits: (ticks: string[]) => boolean };

const one = (when: string): When => ({ when, suits: (ticks) => ticks.includes(when) });
/** With only a season ticked it's for all day, and with only Day or Evening for all year. */
const inSeason = (season: (typeof SEASONS)[number], time: Time): When => ({
  when: `${season} ${time === "Day" ? "days" : "evenings"}`,
  suits: (ticks) => {
    const seasons = SEASONS.filter((name) => ticks.includes(name));
    const times = (["Day", "Evening"] as const).filter((name) => ticks.includes(name));
    return seasons.length + times.length > 0 && (seasons.length === 0 || seasons.includes(season)) && (times.length === 0 || times.includes(time));
  },
});

/** What comes up most often first. His own taps aren't here: having made one up doesn't mean he misses a bottle for it. */
const WHENS: When[] = [one("Everyday"), one("Uni"), ...SEASONS.map((season) => inSeason(season, "Day")), ...SEASONS.map((season) => inSeason(season, "Evening")), one("Date"), one("Late night"), one("Gym"), one("Special occasion")];

/** The biggest first: what he has nothing at all for, then what he only has something he doesn't rate for. */
export function gapsIn(perfumes: Worn[]): Gap[] {
  const gaps = WHENS.flatMap(({ when, suits }) => {
    const fitting = perfumes.filter(({ wear, wearByClaude }) => suits([...wear, ...wearByClaude]));
    const owned = fitting.filter(({ shelf }) => shelf === "own");
    if (owned.some(({ rating }) => rating !== null && rating >= GOOD)) return [];
    return [{ when, badly: owned.map(({ title }) => title), toTry: fitting.filter(({ shelf }) => shelf === "try").map(({ title }) => title) }];
  });
  return gaps.sort((a, b) => Number(a.badly.length > 0) - Number(b.badly.length > 0));
}
