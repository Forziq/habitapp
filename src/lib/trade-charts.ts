// Where everything goes on the trading charts: pure sums, in the units of an SVG's viewBox. The components only draw.
import { dublinParts } from "./day";
import { MIN_GROUP, type Outcome, type StatGroup } from "./trading";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high));

/** A round step that gives two or three lines over a range. */
export function roundStep(range: number): number {
  const rough = range / 2.5;
  const unit = 10 ** Math.floor(Math.log10(rough));
  return ([1, 2, 5, 10].find((n) => n * unit >= rough) ?? 10) * unit;
}

function lines(low: number, high: number): number[] {
  const step = roundStep(high - low || 1);
  // Rounded, because 3 × 0.1 isn't 0.3.
  return Array.from({ length: 6 }, (_, i) => Number(((Math.ceil(low / step) + i) * step).toPrecision(6)) + 0).filter((value) => value <= high);
}

// Today by the clock ------------------------------------------------------------------------------------

export type ClockTrade = {
  id: number;
  /** "MES", "EURUSD". */
  name: string;
  /** Null when nobody knows when it was: it isn't on the clock then, only counted. */
  entry: number | null;
  exit: number | null;
  open: boolean;
  r: number | null;
  /** What it came to, for one without a stop. */
  amount: string;
  outcome: Outcome | null;
};
export type ClockEvent = { title: string; at: number; impact: "high" | "medium" | "low" };

export type ClockBar = {
  id: number;
  x: number;
  width: number;
  /** Top and bottom of its shape. */
  y: number;
  height: number;
  /** bar: up for won and down for lost. diamond: it had no stop, so no R. open: no right edge yet. */
  shape: "bar" | "diamond" | "open";
  won: boolean;
  /** Past the maximum of the day. */
  over: boolean;
  label: { text: string; x: number; y: number };
};

export type ClockChart = {
  from: number;
  to: number;
  zero: number;
  /** The bottom of the plot; the news and the hours are under it. */
  floor: number;
  levels: { r: number; y: number }[];
  bars: ClockBar[];
  /** Null on a past day. */
  now: number | null;
  left: { count: number; x: number; y: number; width: number; height: number } | null;
  over: number;
  /** Trades that can't be placed because their time isn't known. */
  untimed: number;
  news: { x: number; impact: ClockEvent["impact"]; title: string; label: { x: number; anchor: "start" | "end" } | null }[];
  hours: { x: number; text: string }[];
};

const CLOCK = { left: 14, right: 46, foot: 40, pad: 10 * MINUTE, least: 2 * HOUR, ahead: 45 * MINUTE };
/** News this long before the first trade still belongs to it; what comes much later doesn't stretch the day. */
const NEWS_BEFORE = 2 * HOUR;
const NEWS_AHEAD = 4 * HOUR;
/** From this many trades on, a pair is two letters. */
const SHORT_NAMES_FROM = 4;
const LETTER = 7.4;
const LINE = 14;

/** EURUSD is EU, GBPJPY is GJ. Anything else keeps its name, without a contract's month. */
export function shortInstrument(name: string): string {
  return /^[A-Z]{6}$/.test(name) ? `${name[0]}${name[3]}` : name.split(" ")[0].slice(0, 5);
}

const clockTime = (at: number) => {
  const { hour, minute } = dublinParts(new Date(at));
  return { text: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`, minutes: hour * 60 + minute };
};

/** Moves things apart that would touch, as little as it takes, inside [low, high]. They keep their order, and shrink only when there's no room. */
export function spread(items: { x: number; width: number }[], gap: number, low: number, high: number): { x: number; width: number }[] {
  const needed = items.reduce((sum, item) => sum + item.width, 0) + gap * (items.length - 1);
  const scale = Math.min(1, (high - low) / Math.max(needed, 1));
  const placed = items.map((item) => ({ x: item.x + (item.width * (1 - scale)) / 2, width: item.width * scale }));
  const space = gap * scale;
  placed.forEach((item, i) => (item.x = Math.max(item.x, i === 0 ? low : placed[i - 1].x + placed[i - 1].width + space)));
  for (let i = placed.length - 1; i >= 0; i--) placed[i].x = Math.min(placed[i].x, (i === placed.length - 1 ? high : placed[i + 1].x - space) - placed[i].width);
  return placed;
}

/** A day's trades along its hours, each as high as its R. */
export function clockChart({ trades, news, maxTrades, now, width, height, withResults = false }: {
  trades: ClockTrade[];
  news: ClockEvent[];
  maxTrades: number | null;
  /** Null: the day is over. */
  now: number | null;
  width: number;
  height: number;
  /** Room for the R beside each name. */
  withResults?: boolean;
}): ClockChart {
  const timed = trades.filter((trade): trade is ClockTrade & { entry: number } => trade.entry !== null).sort((a, b) => a.entry - b.entry);
  const events = [...news].sort((a, b) => a.at - b.at);
  const ends = timed.map((trade) => (trade.open ? (now ?? trade.entry) : (trade.exit ?? trade.entry)));

  const first = timed[0]?.entry ?? now ?? events[0]?.at ?? 0;
  const early = events.find((event) => event.at >= first - NEWS_BEFORE && event.at <= first)?.at ?? first;
  const last = Math.max(first, now ?? 0, ...ends);
  const next = now === null ? undefined : events.find((event) => event.at > now && event.at <= now + NEWS_AHEAD)?.at;
  const from = Math.min(early, first) - CLOCK.pad;
  const to = Math.max(from + CLOCK.least, last + CLOCK.pad, now === null ? 0 : now + CLOCK.ahead, next === undefined ? 0 : next + CLOCK.pad);

  const plotRight = width - CLOCK.right;
  const across = (at: number) => CLOCK.left + ((at - from) / (to - from)) * (plotRight - CLOCK.left);
  const floor = height - CLOCK.foot;
  const rs = timed.flatMap((trade) => (trade.r === null || trade.open ? [] : [trade.r]));
  const high = Math.max(3.1, ...rs.map((r) => r + 0.9));
  const low = Math.min(-1.38, ...rs.map((r) => r - 0.55));
  const perR = floor / (high - low);
  const down = (r: number) => (high - r) * perR;
  const zero = down(0);
  const step = Math.max(1, Math.ceil((high - low) / 6));
  const levels = Array.from({ length: Math.floor(high / step) + 1 }, (_, i) => i * step).filter((r) => down(r) > 12).map((r) => ({ r, y: down(r) }));
  levels.push({ r: -1, y: down(-1) });
  for (let r = -1 - step; down(r) < floor - 4; r -= step) levels.push({ r, y: down(r) });

  const nowX = now === null ? null : across(now);
  const least = timed.length > 6 ? 11 : 14;
  const places = spread(
    timed.map((trade, i) => {
      const start = across(trade.entry);
      const natural = across(Math.min(ends[i], to)) - start;
      const size = Math.max(least, natural);
      return { x: start - (size - Math.max(0, natural)) / 2, width: size };
    }),
    4,
    CLOCK.left - 8,
    nowX === null ? plotRight : Math.max(nowX - (timed.at(-1)?.open ? 0 : 3), CLOCK.left + least),
  );

  const short = timed.length >= SHORT_NAMES_FROM;
  const taken: { up: boolean; from: number; to: number; y: number }[] = [];
  const bars = timed.map((trade, i): ClockBar => {
    const { x, width: size } = places[i];
    const won = trade.outcome === "win" || (trade.outcome === null && (trade.r ?? 0) > 0);
    const shape = trade.open ? "open" : trade.r === null ? "diamond" : "bar";
    const up = shape !== "bar" || trade.r! >= 0;
    const top = shape === "bar" ? Math.min(zero, down(trade.r!)) : zero - 8;
    const bottom = shape === "bar" ? Math.max(zero, down(trade.r!), top + 3) : zero + 8;
    const name = short ? shortInstrument(trade.name) : trade.name;
    const text = shape === "open" ? `${name} open` : shape === "diamond" ? `${name} ${trade.amount}`.trimEnd() : withResults && !short ? `${name} ${trade.r! > 0 ? "+" : trade.r! < 0 ? "−" : ""}${Math.abs(trade.r!).toFixed(1)}R` : name;
    const half = (text.length * LETTER) / 2;
    const middle = clamp(x + size / 2, half + 2, width - half - 2);
    // Past the maximum there is a frame around it.
    const over = maxTrades !== null && i >= maxTrades;
    let y = up ? top - (over ? 13 : 7) : bottom + (over ? 22 : 16);
    const collides = () => taken.some((one) => one.from < middle + half && one.to > middle - half && Math.abs(one.y - y) < LINE);
    for (let tries = 0; tries < 3 && collides(); tries++) y += up ? -LINE : LINE;
    y = clamp(y, 11, floor - 2);
    taken.push({ up, from: middle - half, to: middle + half, y });
    return { id: trade.id, x, width: size, y: top, height: bottom - top, shape, won, over, label: { text, x: middle, y } };
  });

  const remaining = maxTrades === null || nowX === null ? 0 : maxTrades - trades.length;
  const boxWidth = 56;
  return {
    from,
    to,
    zero,
    floor,
    levels,
    bars,
    now: nowX,
    left: remaining > 0 && nowX !== null ? { count: remaining, x: Math.min(nowX + 12, width - boxWidth - 6), y: zero + 4, width: boxWidth, height: Math.max(22, perR * 0.775) } : null,
    over: maxTrades === null ? 0 : Math.max(0, trades.length - maxTrades),
    untimed: trades.length - timed.length,
    news: placeNews(events.filter((event) => event.at >= from && event.at <= to), across, next, nowX ?? 0, width),
    hours: hourTicks(from, to, across),
  };
}

const IMPACT_ORDER = { high: 2, medium: 1, low: 0 } as const;
const MARK = 12;

/** One mark per moment, the strongest of what comes out together. The next event has its name beside it where there's room. */
function placeNews(events: ClockEvent[], across: (at: number) => number, next: number | undefined, nowX: number, width: number): ClockChart["news"] {
  const marks: (ClockChart["news"][number] & { at: number })[] = [];
  for (const { at, impact, title } of events) {
    const x = across(at);
    const near = marks.at(-1);
    if (near && x - near.x < MARK + 2) {
      if (IMPACT_ORDER[impact] > IMPACT_ORDER[near.impact]) Object.assign(near, { impact, title, at });
    } else marks.push({ x, at, impact, title, label: null });
  }
  return marks.map(({ at, ...mark }, i) => {
    if (at !== next) return mark;
    const room = mark.title.length * 6.4 + MARK + 6;
    // Nor under the now line, which ends in a dot down here.
    const before = Math.max(marks[i - 1]?.x ?? 0, nowX);
    const after = marks[i + 1]?.x ?? width;
    if (mark.x + room < after - MARK) return { ...mark, label: { x: mark.x + MARK, anchor: "start" as const } };
    return mark.x - room > before + MARK ? { ...mark, label: { x: mark.x - MARK, anchor: "end" as const } } : mark;
  });
}

function hourTicks(from: number, to: number, across: (at: number) => number): ClockChart["hours"] {
  const perMinute = (across(to) - across(from)) / ((to - from) / MINUTE);
  const step = [30, 60, 120, 180, 240, 360].find((minutes) => minutes * perMinute >= 52) ?? 720;
  const ticks: ClockChart["hours"] = [];
  for (let at = Math.ceil(from / (30 * MINUTE)) * 30 * MINUTE; at <= to; at += 30 * MINUTE) {
    const { text, minutes } = clockTime(at);
    if (minutes % step === 0) ticks.push({ x: across(at), text });
  }
  return ticks;
}

// The trade thread ---------------------------------------------------------------------------------------

export type BeadKind = "won" | "lost" | "even" | "open";
export type ThreadPoint = { total: number; net: number; outcome: Outcome; solIn: number | null; name: string; tradeId: number | null };
export type Bead = { x: number; y: number; r: number; kind: BeadKind; /** The trades it stands for. */ from: number; to: number };
export type Thread = {
  path: string;
  beads: Bead[];
  /** Trades still open, on the dotted tail: four at most, and how many more there are. */
  tail: { path: string; beads: Bead[]; more: number } | null;
  /** How many trades share a bead. */
  each: number;
  ticks: { value: number; y: number }[];
  start: number;
  end: number;
};

const THREAD = { left: 14, right: 54, top: 20, foot: 32 };
/** Closer together than this, trades share a bead; shared ones are this far apart. */
const CROWDED = 3;
const SHARED = 6.5;
const TAIL_MOST = 4;

const KIND_OF: Record<Outcome, BeadKind> = { win: "won", loss: "lost", breakeven: "even" };

/** Bigger the more SOL was put in. By area, so twice the SOL looks like twice as much. */
function beadSize(solIn: number | null, most: number, largest: number): number {
  const part = solIn === null || most <= 0 ? 0.4 : Math.sqrt(solIn / most);
  return largest * (0.5 + 0.5 * part);
}

const at = (value: number) => Number(value.toFixed(1));

function curve(points: { x: number; y: number }[]): string {
  return points
    .map(({ x, y }, i) => {
      if (i === 0) return `M${at(x)} ${at(y)}`;
      const middle = at((points[i - 1].x + x) / 2);
      return `C${middle} ${at(points[i - 1].y)} ${middle} ${at(y)} ${at(x)} ${at(y)}`;
    })
    .join("");
}

/** The running total as a thread with a bead for each trade, and what is still open hanging off its end. Totals in any one unit. */
export function tradeThread({ points, open, width, height }: { points: ThreadPoint[]; open: number; width: number; height: number }): Thread {
  const shown = Math.min(open, TAIL_MOST);
  const tailLength = shown === 0 ? 0 : 10 + 12 * shown;
  const end = width - THREAD.right - tailLength;
  const room = end - THREAD.left;
  const each = points.length > 0 && room / points.length < CROWDED ? Math.ceil((points.length * SHARED) / room) : 1;
  const groups: { total: number; net: number; solIn: number | null; kind: BeadKind; from: number; to: number }[] = [];
  for (let i = 0; i < points.length; i += each) {
    const members = points.slice(i, i + each);
    const net = members.reduce((sum, one) => sum + one.net, 0);
    const known = members.flatMap((one) => (one.solIn === null ? [] : [one.solIn]));
    groups.push({
      total: members[members.length - 1].total,
      net,
      solIn: known.length === 0 ? null : known.reduce((a, b) => a + b, 0) / known.length,
      kind: each === 1 ? KIND_OF[members[0].outcome] : net > 0 ? "won" : net < 0 ? "lost" : "even",
      from: i,
      to: i + members.length - 1,
    });
  }
  const totals = [0, ...groups.map((one) => one.total)];
  const low = Math.min(...totals);
  const high = Math.max(...totals);
  const bottom = height - THREAD.foot;
  const down = (value: number) => (high === low ? bottom : THREAD.top + ((high - value) / (high - low)) * (bottom - THREAD.top));
  const step = room / Math.max(groups.length, 1);
  const largest = clamp(2.4 + step * 0.4, 3.4, width > 600 ? 8.5 : 6);
  const most = Math.max(0, ...groups.map((one) => one.solIn ?? 0));
  const beads = groups.map((one, i): Bead => ({ x: at(THREAD.left + step * (i + 1)), y: at(down(one.total)), r: at(beadSize(one.solIn, most, largest)), kind: one.kind, from: one.from, to: one.to }));
  const endY = down(totals[totals.length - 1]);
  return {
    path: curve([{ x: THREAD.left, y: down(0) }, ...beads]),
    beads,
    tail:
      shown === 0
        ? null
        : {
            path: `M${at(end)} ${at(endY)}h${tailLength}`,
            beads: Array.from({ length: shown }, (_, i): Bead => ({ x: at(end + 18 + 12 * i), y: at(endY), r: 4.6, kind: "open", from: i, to: i })),
            more: open - shown,
          },
    each,
    ticks: lines(low, high).map((value) => ({ value, y: down(value) })),
    start: THREAD.left,
    end,
  };
}

/** The slowest and longest a thread opens: few beads come a beat apart, many share the whole time. */
const OPENING = { step: 120, whole: 3400 };

/** How a thread opens: its line runs at an even pace from bead to bead, and each bead pops as the line reaches it. */
export function threadOpening({ beads, path, tail }: Thread): { /** Milliseconds between two beads. */ step: number; /** The part of the line drawn at each bead, as CSS easing. */ pace: string } {
  const step = Math.round(Math.min(OPENING.step, OPENING.whole / Math.max(1, beads.length + (tail?.beads.length ?? 0))));
  const lengths = pathLengths(path);
  const whole = lengths.reduce((sum, one) => sum + one, 0);
  let drawn = 0;
  const parts = lengths.map((one) => Number(((drawn += one) / (whole || 1)).toFixed(4)));
  return { step, pace: parts.length > 0 ? `linear(0, ${parts.join(", ")})` : "linear" };
}

/** The length of each curve in a path made by curve(). */
function pathLengths(path: string): number[] {
  const [start, ...curves] = path.split("C").map((part) => part.replace("M", "").trim().split(/\s+/).map(Number));
  let [x, y] = start;
  return curves.map(([x1, y1, x2, y2, endX, endY]) => {
    let length = 0;
    let before = [x, y];
    for (let i = 1; i <= 12; i++) {
      const t = i / 12;
      const along = (a: number, b: number, c: number, d: number) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * d;
      const next = [along(x, x1, x2, endX), along(y, y1, y2, endY)];
      length += Math.hypot(next[0] - before[0], next[1] - before[1]);
      before = next;
    }
    [x, y] = [endX, endY];
    return length;
  });
}

export type DayTrade = { id: number; name: string; outcome: Outcome | null; open: boolean; solIn: number | null; holdSeconds: number | null };
export type DayThread = {
  path: string;
  /** Through the beads that are left. */
  rest: string;
  beads: (Bead & { id: number; name: string; held: string; heldY: number })[];
  left: { x: number; y: number; r: number }[];
  /** Where the maximum was passed. */
  limit: { from: number; to: number } | null;
  over: number;
  height: number;
  /** Too many trades for words under each. */
  crowded: boolean;
};

const DAY = { edge: 16, namedEdge: 34, largest: 9.8 };
/** The furthest two beads stand apart, so three trades don't stretch over the whole panel. */
const WIDEST = { plain: 56, open: 40, named: 110 };

/** "42s", "7m", "3h", "2d": how long, in as little room as it takes. */
export function shortHold(seconds: number | null): string {
  if (seconds === null) return "–";
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3570) return `${Math.round(seconds / 60)}m`;
  if (seconds < 47.5 * 3600) return `${Math.round(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86_400)}d`;
}

/** One day's trades in a row, up and down along a thread, with the ones that are left up to the maximum. */
export function dayThread({ trades, maxTrades, width, names = false }: { trades: DayTrade[]; maxTrades: number | null; width: number; /** Each bead has its name under it. */ names?: boolean }): DayThread {
  const slots = Math.max(trades.length, maxTrades ?? 0);
  const edge = names ? DAY.namedEdge : DAY.edge;
  const step = Math.min((width - 2 * edge) / Math.max(slots - 1, 1), names ? WIDEST.named : maxTrades === null ? WIDEST.open : WIDEST.plain);
  const label = names ? 62 : 27;
  const twoRows = step < label;
  const crowded = step * 2 < label;
  const [high, low] = twoRows ? [18, 32] : [24, 38];
  const largest = Math.min(DAY.largest, step * 0.375);
  const place = (i: number) => ({ x: at(edge + i * step), y: i % 2 === 0 ? high : low });
  const wave = (from: number, to: number) => {
    if (to <= from) return "";
    let path = `M${place(from).x} ${place(from).y}`;
    for (let i = from + 1; i <= to; i++) {
      const [a, b] = [place(i - 1), place(i)];
      path += `Q${at((a.x + b.x) / 2)} ${b.y > a.y ? high - 5 : low + 5} ${b.x} ${b.y}`;
    }
    return path;
  };
  const most = Math.max(0, ...trades.map((trade) => trade.solIn ?? 0));
  const over = maxTrades === null ? 0 : Math.max(0, trades.length - maxTrades);
  const rowHeight = names ? 26 : 13;
  const lines = names ? [66, 66 + rowHeight] : [64, 77];
  return {
    path: wave(0, trades.length - 1),
    rest: slots > trades.length ? wave(Math.max(0, trades.length - 1), slots - 1) : "",
    beads: trades.map((trade, i) => ({
      ...place(i),
      id: trade.id,
      name: trade.name,
      r: at(beadSize(trade.solIn, most, largest)),
      kind: trade.open ? "open" : trade.outcome === null ? "even" : KIND_OF[trade.outcome],
      from: i,
      to: i,
      held: trade.open ? "open" : shortHold(trade.holdSeconds),
      heldY: twoRows ? lines[i % 2 === 0 ? 1 : 0] : lines[names ? 0 : 1],
    })),
    left: Array.from({ length: slots - trades.length }, (_, i) => ({ ...place(trades.length + i), r: at(Math.min(7, step * 0.42)) })),
    limit: over > 0 ? { from: at(edge + (maxTrades! - 0.5) * step), to: at(Math.min(width, edge + (trades.length - 1) * step + edge)) } : null,
    over,
    height: crowded ? 56 : names ? (twoRows ? 110 : 84) : 82,
    crowded,
  };
}

// Breakdowns ---------------------------------------------------------------------------------------------

/** One group as a chart shows it. */
export type BreakGroup = Pick<StatGroup, "key" | "label" | "trades" | "wins" | "losses" | "net" | "totalR"> & { /** Under its column. */ short: string; winRate: number | null; enough: boolean };

const merged = (key: string, label: string, members: Pick<StatGroup, "trades" | "wins" | "losses" | "net" | "totalR">[]): BreakGroup => {
  const sum = (field: "trades" | "wins" | "losses" | "net") => members.reduce((total, one) => total + one[field], 0);
  const [trades, wins, losses] = [sum("trades"), sum("wins"), sum("losses")];
  const rs = members.flatMap(({ totalR }) => (totalR === null ? [] : [totalR]));
  const totalR = rs.length === 0 ? null : rs.reduce((total, r) => total + r, 0);
  return { key, label, short: label, totalR, trades, wins, losses, net: sum("net"), winRate: wins + losses === 0 ? null : wins / (wins + losses), enough: trades >= MIN_GROUP };
};

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** Every day of the week, traded or not. weekend: the market has one. Without it, a weekend day is only there for a trade that was taken on it. */
export function weekdayGroups(groups: StatGroup[], weekend: boolean): BreakGroup[] {
  return WEEKDAYS.map((day, i) => ({ ...merged(String(i), day, groups.filter((one) => one.key === String(i))), short: day.slice(0, 3) })).filter((one, i) => weekend || i < 5 || one.trades > 0);
}

/** Up to six hours stay as they are; more become six blocks of four. */
export function hourGroups(groups: StatGroup[]): BreakGroup[] {
  if (groups.length <= 6) return groups.map((one) => ({ ...merged(one.key, one.label, [one]), short: one.key }));
  return Array.from({ length: 6 }, (_, i) => {
    const label = `${String(i * 4).padStart(2, "0")}–${String(i * 4 + 4).padStart(2, "0")}`;
    return merged(label, label, groups.filter((one) => Math.floor(Number(one.key) / 4) === i));
  });
}

/** Every group of a fixed list, with or without trades, then any that isn't on it. names: each label with what fits under its column. */
export function listedGroups(groups: StatGroup[], names: readonly (readonly [label: string, short: string])[]): BreakGroup[] {
  const listed = names.map(([label, short]) => ({ ...merged(label, label, groups.filter((one) => one.label === label)), short }));
  return [...listed, ...plainGroups(groups.filter((one) => !names.some(([label]) => label === one.label)))];
}

/** Groups as they come. shorten: what fits under a column. */
export function plainGroups(groups: StatGroup[], shorten: (label: string) => string = (label) => label): BreakGroup[] {
  return groups.map((one) => ({ ...merged(one.key, one.label, [one]), short: shorten(one.label) }));
}

/** Nothing was ever marked: every trade is in the group without a name. */
export const isUnmarked = (groups: StatGroup[]) => groups.every((one) => one.key === "");

/** What the chart has to say about small groups, or null when each is big enough. */
export function fewNote(groups: BreakGroup[]): "all" | "some" | null {
  const used = groups.filter((one) => one.trades > 0);
  const few = used.filter((one) => !one.enough).length;
  return few === 0 ? null : few === used.length ? "all" : "some";
}

export type Column = { group: BreakGroup; x: number; /** Where its figure starts and how high it is. */ y: number; height: number; width: number; r: number; labelY: number };
export type Columns = { zero: number; columns: Column[]; names: number };

const COLUMN = { top: 18, foot: 70, letter: 6.7 };

/** Whether every name fits under its own column. If not, the groups are rows. */
export function fitsColumns(groups: BreakGroup[], width: number): boolean {
  return groups.length <= 7 && groups.every((one) => one.short.length * COLUMN.letter <= width / groups.length - 2);
}

/** bars: square columns from the zero line. stems: a line with a bead, bigger the more trades it holds. */
export function breakdownColumns({ groups, width, height, shape }: { groups: BreakGroup[]; width: number; height: number; shape: "bars" | "stems" }): Columns {
  const most = Math.max(0, ...groups.map((one) => one.net));
  const least = Math.min(0, ...groups.map((one) => one.net));
  const range = most - least || 1;
  const bead = shape === "stems" ? 12 : 0;
  const top = COLUMN.top + (most > 0 ? bead : 0);
  const bottom = height - COLUMN.foot - (least < 0 ? bead : 0);
  const zero = top + (most / range) * (bottom - top);
  const slot = width / Math.max(groups.length, 1);
  return {
    zero,
    names: height - 31,
    columns: groups.map((group, i) => {
      const x = slot * (i + 0.5);
      const y = zero - (group.net / range) * (bottom - top);
      const r = Math.min(12, 5.6 + 1.75 * Math.sqrt(group.trades));
      const size = Math.min(44, slot * 0.56);
      const reach = shape === "stems" ? r : 0;
      return { group, x, y, r, width: size, height: Math.max(1.5, Math.abs(y - zero)), labelY: group.net < 0 ? Math.max(y, zero) + reach + 14 : Math.min(y, zero) - reach - 5 };
    }),
  };
}

// Lines and bars -------------------------------------------------------------------------------------------

/** The net as steps: each trade moves the level. */
export function stepLine({ totals, width, height }: { /** After each trade, without the zero they start from. */ totals: number[]; width: number; height: number }): { path: string; end: { x: number; y: number }; ticks: { value: number; y: number }[]; start: number } {
  const all = [0, ...totals];
  const low = Math.min(...all);
  const high = Math.max(...all);
  const [top, bottom, left, right] = [22, height - 26, 20, width - 66];
  const down = (value: number) => (high === low ? bottom : top + ((high - value) / (high - low)) * (bottom - top));
  const step = (right - left) / Math.max(totals.length, 1);
  const path = `M${left} ${at(down(0))}${totals.map((total, i) => `H${at(left + step * (i + 1))}V${at(down(total))}`).join("")}`;
  return { path, end: { x: right, y: down(all[all.length - 1]) }, ticks: lines(low, high).map((value) => ({ value, y: down(value) })), start: left };
}

/** A little more than a full stop is slippage. */
const PAST_STOP = -1.05;

export type RBar = { x: number; y: number; width: number; height: number; won: boolean; /** It lost more than its stop. */ past: boolean; r: number };

/** Each trade's R from the zero line, the latest on the right. */
export function rBars({ results, width, height }: { results: number[]; width: number; height: number }): { bars: RBar[]; zero: number; two: number; stop: number; past: number } {
  const high = Math.max(2.4, ...results) + 0.12;
  const low = Math.min(-1.4, ...results) - 0.55;
  const down = (r: number) => ((high - r) / (high - low)) * height;
  const [left, right] = [16, width - 46];
  const slot = Math.min(25, (right - left) / Math.max(results.length, 1));
  const zero = down(0);
  const bars = results.map((r, i): RBar => ({ x: left + slot * i, y: Math.min(zero, down(r)), width: slot * 0.66, height: Math.max(2, Math.abs(down(r) - zero)), won: r > 0, past: r < PAST_STOP, r }));
  return { bars, zero, two: down(2), stop: down(-1), past: bars.filter((one) => one.past).length };
}

// One trade ----------------------------------------------------------------------------------------------------

type Prices = { entry: number | null; stop: number | null; target: number | null };
export type LevelName = "Target" | "Exit" | "Entry" | "Stop";
export type LevelsChart = {
  /** Each price once, best for the trade at the top. labelY keeps their words apart. */
  lines: { name: LevelName; price: string; y: number; labelY: number }[];
  /** Entry to target above, entry to stop below. */
  planned: { entry: number; target: number | null; stop: number | null; rr: number | null } | null;
  /** Entry to exit. */
  real: { top: number; bottom: number; won: boolean } | null;
};

/**
 * What was planned and what came of it on the same prices, with profit always up, on a short too.
 * Null when there's nothing to compare: no entry, or no other price.
 */
export function priceLevels({ direction, trade, plan, exit, height }: {
  direction: "long" | "short" | null;
  trade: { [K in keyof Prices]: string | null };
  /** Its plan's own prices, where there is one. */
  plan: { [K in keyof Prices]: string | null } | null;
  exit: string | null;
  height: number;
}): LevelsChart | null {
  const number = (text: string | null | undefined) => (text ? Number(text) : null);
  const entry = number(trade.entry);
  if (entry === null || direction === null) return null;
  const stopText = trade.stop ?? plan?.stop ?? null;
  const targetText = trade.target ?? plan?.target ?? null;
  const aim: Prices = { entry: number(plan?.entry) ?? entry, stop: number(plan?.stop) ?? number(stopText), target: number(plan?.target) ?? number(targetText) };
  const out = number(exit);
  const values = [entry, out, aim.entry, aim.stop, aim.target, number(stopText), number(targetText)].filter((value): value is number => value !== null);
  if (new Set(values).size < 2) return null;
  const sign = direction === "long" ? 1 : -1;
  const best = Math.max(...values.map((value) => value * sign));
  const worst = Math.min(...values.map((value) => value * sign));
  const [top, bottom] = [30, height - 34];
  const down = (value: number) => top + ((best - value * sign) / (best - worst)) * (bottom - top);

  const named: [LevelName, string | null][] = [["Target", targetText], ["Exit", exit], ["Entry", trade.entry], ["Stop", stopText]];
  const lines = named.flatMap(([name, price]) => (price === null ? [] : [{ name, price, y: down(Number(price)), labelY: 0 }])).sort((a, b) => a.y - b.y);
  spread(lines.map((line) => ({ x: line.y - 13, width: 13 })), 3, 6, height - 6).forEach((place, i) => (lines[i].labelY = place.x + place.width - 3));
  const [risk, reward] = [aim.stop === null ? null : Math.abs(aim.entry! - aim.stop), aim.target === null ? null : Math.abs(aim.target - aim.entry!)];
  return {
    lines,
    planned: aim.stop === null && aim.target === null ? null : { entry: down(aim.entry!), target: aim.target === null ? null : down(aim.target), stop: aim.stop === null ? null : down(aim.stop), rr: risk && reward !== null ? Math.round((reward / risk) * 10) / 10 : null },
    real: out === null ? null : { top: Math.min(down(entry), down(out)), bottom: Math.max(down(entry), down(out)), won: (out - entry) * sign > 0 },
  };
}

export type FillPoint = { at: number; kind: "buy" | "sell" | "received" | "sent"; sol: number | null };
export type FillsChart = { line: number; end: number; now: number | null; marks: (FillPoint & { x: number; y: number; r: number; /** There's room for its words. */ words: boolean })[] };

/** Every buy hangs under the thread and every sell stands on it, each at its time and as big as its SOL. */
export function fillsThread({ fills, open, width, height }: { fills: FillPoint[]; open: boolean; width: number; height: number }): FillsChart {
  const [left, right] = [42, width - (open ? 74 : 46)];
  const line = height * 0.5;
  const first = fills[0]?.at ?? 0;
  const last = fills[fills.length - 1]?.at ?? first;
  const most = Math.max(...fills.map((fill) => fill.sol ?? 0), 1e-9);
  const size = (sol: number | null) => (sol === null ? 4 : 5 + 7 * Math.sqrt(sol / most));
  const places = spread(fills.map((fill) => ({ x: (last === first ? left : left + ((fill.at - first) / (last - first)) * (right - left)) - 9, width: 18 })), 6, left - 9, right + 9);
  const ends: Record<"up" | "down", number> = { up: -Infinity, down: -Infinity };
  const marks = fills.map((fill, i) => {
    const x = places[i].x + places[i].width / 2;
    const buys = fill.kind === "buy" || fill.kind === "received";
    const r = Math.min(size(fill.sol), places[i].width / 2 + 4);
    const stem = fill.sol === null ? 16 : 26 + 20 * (fill.sol / most);
    const side = buys ? "down" : "up";
    const words = x - ends[side] >= 58;
    if (words) ends[side] = x;
    return { ...fill, x, y: buys ? line + stem : line - stem, r, words };
  });
  return { line, end: marks[marks.length - 1]?.x ?? left, now: open ? width - 40 : null, marks };
}

// A prop firm account --------------------------------------------------------------------------------------------

export type LadderRung = { name: "Target" | "Now" | "Daily limit" | "Drawdown floor"; value: number };

/** The levels that matter to an account from the top down. Words that would touch go to the other side of their line, and the balance's stay put. */
export function ladder(rungs: LadderRung[], height: number): (LadderRung & { y: number; labelY: number })[] {
  const values = rungs.map((rung) => rung.value);
  const [high, low] = [Math.max(...values), Math.min(...values)];
  const [top, bottom] = [24, height - 28];
  const placed = rungs
    .map((rung) => ({ ...rung, y: high === low ? (top + bottom) / 2 : top + ((high - rung.value) / (high - low)) * (bottom - top) }))
    .sort((a, b) => a.y - b.y || Number(b.name === "Now") - Number(a.name === "Now"))
    .map((rung) => ({ ...rung, labelY: rung.y - 6 }));
  let last = -Infinity;
  for (const rung of placed) {
    if (rung.labelY - last < 15) rung.labelY = Math.max(rung.y + 16, last + 15);
    last = rung.labelY;
  }
  return placed;
}

/** Two totals day by day as steps, the lower one the level the upper must stay above. Both start from their first value. */
export function stepPair({ upper, lower, width, height }: { upper: number[]; lower: number[]; width: number; height: number }) {
  const all = [...upper, ...lower];
  const [low, high] = [Math.min(...all), Math.max(...all)];
  const [top, bottom, left, right] = [20, height - 32, 16, width - 62];
  const down = (value: number) => at(high === low ? bottom : top + ((high - value) / (high - low)) * (bottom - top));
  const step = (right - left) / Math.max(upper.length - 1, 1);
  const path = (values: number[]) => `M${left} ${down(values[0])}${values.slice(1).map((value, i) => `H${at(left + step * (i + 1))}V${down(value)}`).join("")}`;
  const back = lower.map((value, i) => ({ x: at(left + step * i), y: down(value) })).reverse();
  const area = `${path(upper)}V${back[0].y}${back.slice(1).map(({ x }, i) => `V${back[i].y}H${x}`).join("")}V${back[back.length - 1].y}Z`;
  const middle = Math.floor((upper.length - 1) / 2);
  return { upper: path(upper), lower: path(lower), area, ticks: lines(low, high).map((value) => ({ value, y: down(value) })), start: left, end: { x: right, y: down(upper[upper.length - 1]) }, names: { x: at(left + step * middle), upper: down(upper[middle]) - 8, lower: down(lower[middle]) + 18 } };
}
