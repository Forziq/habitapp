// Countdowns from Habit as an iPhone Home Screen widget, for the Scriptable app.
// Each one is a ring that fills up as its day comes closer, on the app's field of threads.
// Small: the nearest one, or the one whose name is in the widget's Parameter field. Medium: up to three.
// Copy it from Settings → Integrations → Countdown widget: the token is filled in there. It can only read
// the names, dates and times of your countdowns, and the app's theme and accent colour.
/* global ListWidget, Color, Font, Request, FileManager, Script, DrawContext, Path, Point, Rect, Size, Device, config, args */

const BASE_URL = "https://habit.egorgrigorciuc.dev";
const TOKEN = "PASTE_TOKEN_HERE";
const PAGE = "/grow/countdowns";
const CACHE = "habit-countdowns-2.json";
const REFRESH_MINUTES = 15;
const DAY_MS = 86400000;
const MEDIUM_MOST = 3;
/** Pictures are drawn this much larger than they're shown. */
const SCALE = 3;

const GRAPHITE = { dark: true, ground: "#070a12", ink: "#e8eef8", ink2: "#a3aec2", glass: ["#101830", 0.9], track: ["#96acd7", 0.18], blobs: [["#4f46e5", 0.5], ["#0d9488", 0.36], ["#7650c4", 0.4]], thread: 0.2, node: 0.7 };
/** The app's themes, by the names its settings have for them. */
const LOOKS = {
  light: { dark: false, ground: "#edf0f6", ink: "#0b1222", ink2: "#46526a", glass: ["#ffffff", 0.86], track: ["#142046", 0.1], blobs: [["#8f88ff", 0.4], ["#5fd0c4", 0.36], ["#ffb89a", 0.34]], thread: 0.22, node: 0.5 },
  graphite: GRAPHITE,
  black: { ...GRAPHITE, ground: "#000000", glass: ["#0d121d", 0.94], blobs: [["#4f46e5", 0.24], ["#0d9488", 0.18], ["#7650c4", 0.2]] },
};
/**
 * The theme picked in the app. Drawn pictures can't change by themselves, and a widget is often told the wrong thing
 * when it asks the phone, so that is only done while the app follows the device too.
 */
function lookOf({ theme = "system", darkStyle = "graphite" } = {}) {
  const dark = theme === "system" ? Device.isUsingDarkAppearance() : theme === "dark";
  return dark ? LOOKS[darkStyle] : LOOKS.light;
}
let LOOK = lookOf();
/** The app's own, until the server has said which one is picked. */
const ACCENT = { light: "#0369a1", dark: "#3cc8ff" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

class HttpError extends Error {
  constructor(status) {
    super(`HTTP ${status}`);
    this.status = status;
  }
}

async function fetchData() {
  const request = new Request(`${BASE_URL}/api/widget/countdowns`);
  request.headers = { Authorization: `Bearer ${TOKEN}`, Accept: "application/json" };
  request.timeoutInterval = 20;
  const body = await request.loadJSON();
  const status = request.response?.statusCode ?? 0;
  if (status < 200 || status >= 300) throw new HttpError(status);
  return body;
}

/** The last answer, kept on the phone for when it's offline. */
function cache() {
  const files = FileManager.local();
  const path = files.joinPath(files.documentsDirectory(), CACHE);
  return {
    read: () => (files.fileExists(path) ? JSON.parse(files.readString(path)) : null),
    write: (data) => files.writeString(path, JSON.stringify(data)),
  };
}

// Time ---------------------------------------------------------------------------------------

const midnight = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const momentOf = ({ date, time }) => new Date(`${date}T${time ?? "00:00"}:00`);
/** Calendar days, rounded so a change of the clocks doesn't cut one short. */
const daysBetween = (from, to) => Math.round((midnight(to).getTime() - midnight(from).getTime()) / DAY_MS);

/** Whole months from one day to a later one, and the days left over. */
function monthsBetween(from, to) {
  const at = (count) => {
    const last = new Date(from.getFullYear(), from.getMonth() + count + 1, 0).getDate();
    return new Date(from.getFullYear(), from.getMonth() + count, Math.min(from.getDate(), last));
  };
  let months = (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth();
  if (at(months) > midnight(to)) months--;
  return { months, days: daysBetween(at(months), to) };
}

/** What stands in the ring: one number with its unit under it, two short ones beside each other, or a word. */
function leftOf(one, now) {
  const at = momentOf(one);
  if (at <= now) return { word: "Today" };
  // In its last 24 hours iOS counts it down by itself, so it's right between two refreshes.
  if (at.getTime() - now.getTime() < DAY_MS) return { until: at };
  const days = daysBetween(now, at);
  const { months, days: rest } = monthsBetween(midnight(now), at);
  if (one.format !== "months" || months === 0) return { number: days, unit: days === 1 ? "day" : "days" };
  if (rest === 0) return { number: months, unit: months === 1 ? "month" : "months" };
  return { months, days: rest };
}

/** How much of the wait is over, from 0 to 1. */
function progressOf(one, now) {
  const end = momentOf(one).getTime();
  const start = new Date(`${one.since ?? one.date}T00:00:00`).getTime();
  return end <= now.getTime() ? 1 : start >= end ? 0 : Math.min(1, Math.max(0, (now.getTime() - start) / (end - start)));
}

/** "Thu 28 Jan, 18:30", or with its year when it's more than one away. */
function dateLine({ date, time }, now) {
  const [year, month, day] = date.split("-").map(Number);
  const at = new Date(year, month - 1, day);
  const words = `${day} ${MONTHS[month - 1]}`;
  if (monthsBetween(midnight(now), at).months >= 12) return `${words} ${year}`;
  return [`${WEEKDAYS[at.getDay()]} ${words}`, time].filter(Boolean).join(", ");
}

// Drawing ------------------------------------------------------------------------------------

function canvas(width, height) {
  const draw = new DrawContext();
  draw.size = new Size(width * SCALE, height * SCALE);
  draw.respectScreenScale = false;
  draw.opaque = false;
  return draw;
}

function disc(draw, x, y, radius, colour) {
  draw.setFillColor(colour);
  draw.fillEllipse(new Rect((x - radius) * SCALE, (y - radius) * SCALE, radius * 2 * SCALE, radius * 2 * SCALE));
}

/** A soft light: discs on top of each other, since there is no blur here. */
function glow(draw, x, y, radius, hex, strength) {
  const steps = 28;
  for (let i = 0; i < steps; i++) disc(draw, x, y, radius * (1 - i / steps), new Color(hex, (strength * 1.6) / steps));
}

function curve(draw, [from, one, two, to], width, colour) {
  const at = ([x, y]) => new Point(x * SCALE, y * SCALE);
  const path = new Path();
  path.move(at(from));
  path.addCurve(at(to), at(one), at(two));
  draw.addPath(path);
  draw.setStrokeColor(colour);
  draw.setLineWidth(width * SCALE);
  draw.strokePath();
}

/** The app's field: three soft colours, and threads that run from ring to ring and never through a word. centres: where the rings are. */
function fieldImage(width, height, centres, accent) {
  const draw = canvas(width, height);
  draw.setFillColor(new Color(LOOK.ground));
  draw.fillRect(new Rect(0, 0, width * SCALE, height * SCALE));
  const [first, second, third] = LOOK.blobs;
  glow(draw, width * 0.08, height * 0.05, height * 0.95, ...first);
  glow(draw, width * 0.95, height * 1.02, height * 0.9, ...second);
  glow(draw, width * 0.7, -height * 0.12, height * 0.75, ...third);

  const line = (strength) => new Color(accent, LOOK.thread * strength);
  // With words beside it, the last thread goes over them.
  const wordsBeside = centres.length === 1 && width > height;
  const stops = centres.length === 0 ? [] : [[-20, height * 0.56], ...centres, [width + 20, height * (wordsBeside ? -0.3 : 0.3)]];
  for (let i = 1; i < stops.length; i++) {
    const [[x1, y1], [x2, y2]] = [stops[i - 1], stops[i]];
    const bend = (x2 - x1) / 2;
    // Three threads that leave one ring together and come back together at the next.
    for (const [lift, strength] of [[0, 2.4], [-34, 1.2], [wordsBeside ? -60 : 26, 1.2]]) curve(draw, [[x1, y1], [x1 + bend, y1 + lift], [x2 - bend, y2 + lift], [x2, y2]], 1, line(strength));
  }
  curve(draw, [[-10, height * 0.1], [width * 0.3, -height * 0.04], [width * 0.6, height * 0.12], [width + 10, height * 0.02]], 0.8, line(0.9));
  for (const [x, y, size] of [[0.06, 0.07, 1.6], [0.5, 0.045, 1.4], [0.93, 0.08, 1.8], [0.03, 0.9, 1.5], [0.97, 0.9, 1.4]]) {
    glow(draw, width * x, height * y, size * 4, accent, 0.3);
    disc(draw, width * x, height * y, size, new Color(accent, LOOK.node));
  }
  return draw.getImage();
}

/** A ring on a disc of glass: the wait so far clockwise from the top, with a light at its end. */
function ringImage(size, progress, accent) {
  const draw = canvas(size, size);
  const width = size * 0.06;
  // Room around it for the light.
  const radius = size / 2 - width * 1.6;
  const centre = size / 2;
  const at = (part) => {
    const angle = 2 * Math.PI * part - Math.PI / 2;
    return [centre + radius * Math.cos(angle), centre + radius * Math.sin(angle)];
  };
  const circle = (r) => new Rect((centre - r) * SCALE, (centre - r) * SCALE, r * 2 * SCALE, r * 2 * SCALE);
  disc(draw, centre, centre, radius, new Color(...LOOK.glass));
  draw.setLineWidth(width * SCALE);
  draw.setStrokeColor(new Color(...LOOK.track));
  draw.strokeEllipse(circle(radius));

  // A new one has its light and a little of the ring, so it never looks broken.
  const shown = Math.max(0.03, progress);
  const steps = Math.max(2, Math.ceil(shown * 90));
  const dot = (part, r, colour) => disc(draw, ...at(part), r, colour);
  const path = new Path();
  path.addLines(Array.from({ length: steps + 1 }, (_, i) => at((shown * i) / steps)).map(([x, y]) => new Point(x * SCALE, y * SCALE)));
  draw.addPath(path);
  draw.setStrokeColor(new Color(accent));
  draw.strokePath();
  dot(0, width / 2, new Color(accent));
  const [x, y] = at(shown);
  glow(draw, x, y, width * 1.6, accent, 0.7);
  dot(shown, width * 0.78, new Color(accent));
  dot(shown, width * 0.34, new Color("#ffffff"));
  return draw.getImage();
}

// Layout -------------------------------------------------------------------------------------

function addLabel(stack, text, { font = Font.systemFont(12), colour = LOOK.ink, lines = 1, centred = false, least = 0.7 } = {}) {
  const label = stack.addText(text);
  label.font = font;
  label.textColor = new Color(colour);
  label.lineLimit = lines;
  label.minimumScaleFactor = least;
  if (centred) label.centerAlignText();
  return label;
}

/** A row with something in the middle of it. */
function addCentred(stack, add) {
  const row = stack.addStack();
  row.addSpacer();
  add(row);
  row.addSpacer();
}

/** A ring with what is left inside it. */
function addRing(stack, one, now, size, accent) {
  const ring = stack.addStack();
  ring.size = new Size(size, size);
  ring.layoutVertically();
  ring.backgroundImage = ringImage(size, progressOf(one, now), accent);
  const left = leftOf(one, now);
  const room = size * (left.until ? 0.11 : 0.17);
  ring.setPadding(0, room, 0, room);
  ring.addSpacer();
  const strong = (part) => Font.semiboldRoundedSystemFont(size * part);
  if (left.word) addCentred(ring, (row) => addLabel(row, left.word, { font: strong(0.2), colour: accent }));
  else if (left.until) {
    // A timer takes all the width there is, so it's centred by its own text.
    const timer = ring.addDate(left.until);
    timer.applyTimerStyle();
    timer.font = strong(0.15);
    timer.textColor = new Color(LOOK.ink);
    timer.lineLimit = 1;
    timer.minimumScaleFactor = 0.6;
    timer.centerAlignText();
  } else if (left.months) {
    for (const [count, unit] of [[left.months, left.months === 1 ? "month" : "months"], [left.days, left.days === 1 ? "day" : "days"]]) {
      addCentred(ring, (row) => {
        row.centerAlignContent();
        addLabel(row, String(count), { font: strong(0.22) });
        row.addSpacer(2);
        addLabel(row, unit, { font: Font.mediumSystemFont(size * 0.1), colour: LOOK.ink2 });
      });
    }
  } else {
    addCentred(ring, (row) => addLabel(row, String(left.number), { font: strong(left.number > 999 ? 0.26 : 0.36) }));
    addCentred(ring, (row) => addLabel(row, left.unit, { font: Font.mediumSystemFont(size * 0.12), colour: LOOK.ink2 }));
  }
  ring.addSpacer();
}

/** A ring with its name and date under it. */
function addColumn(stack, one, now, { width, ring, accent }) {
  const column = stack.addStack();
  column.layoutVertically();
  column.size = new Size(width, 0);
  addCentred(column, (row) => addRing(row, one, now, ring, accent));
  column.addSpacer(3);
  addCentred(column, (row) => addLabel(row, one.name, { font: Font.semiboldSystemFont(14), centred: true, least: 0.85 }));
  column.addSpacer(1);
  addCentred(column, (row) => addLabel(row, dateLine(one, now), { font: Font.systemFont(11), colour: LOOK.ink2, centred: true }));
}

/** width and height: about what the widget is on most iPhones. The picture behind it stretches to fit the others. */
function newWidget({ width, height, centres, accent }) {
  const widget = new ListWidget();
  widget.backgroundColor = new Color(LOOK.ground);
  widget.backgroundImage = fieldImage(width, height, centres, accent);
  widget.setPadding(10, 10, 10, 10);
  widget.url = BASE_URL + PAGE;
  widget.refreshAfterDate = new Date(Date.now() + REFRESH_MINUTES * 60 * 1000);
  return widget;
}

const SMALL = { width: 158, height: 158 };
const MEDIUM = { width: 338, height: 158 };
/** How far down the middle of a ring is, with its name and date under it. */
const RING_AT = 62;

function smallWidget(one, now, accent) {
  const widget = newWidget({ ...SMALL, centres: [[SMALL.width / 2, RING_AT]], accent });
  widget.addSpacer();
  addColumn(widget, one, now, { width: 138, ring: 98, accent });
  widget.addSpacer();
  return widget;
}

/** One alone has its name beside it, large. Two or three stand in a row. */
function mediumWidget(countdowns, now, accent) {
  const shown = countdowns.slice(0, MEDIUM_MOST);
  if (shown.length === 1) {
    const [one] = shown;
    const widget = newWidget({ ...MEDIUM, centres: [[82, MEDIUM.height / 2]], accent });
    const row = widget.addStack();
    row.centerAlignContent();
    row.addSpacer(8);
    addRing(row, one, now, 126, accent);
    row.addSpacer(16);
    const words = row.addStack();
    words.layoutVertically();
    addLabel(words, one.name, { font: Font.semiboldSystemFont(22), lines: 2 });
    words.addSpacer(4);
    addLabel(words, dateLine(one, now), { font: Font.systemFont(14), colour: LOOK.ink2 });
    row.addSpacer();
    return widget;
  }
  const width = shown.length === 2 ? 140 : 104;
  const gap = (MEDIUM.width - 20 - width * shown.length) / (shown.length + 1);
  const widget = newWidget({ ...MEDIUM, centres: shown.map((_, i) => [10 + gap * (i + 1) + width * (i + 0.5), RING_AT]), accent });
  widget.addSpacer();
  const row = widget.addStack();
  row.addSpacer();
  for (const one of shown) {
    addColumn(row, one, now, { width, ring: shown.length === 2 ? 98 : 94, accent });
    row.addSpacer();
  }
  widget.addSpacer();
  return widget;
}

function messageWidget(family, title, detail) {
  const widget = newWidget({ ...(family === "medium" ? MEDIUM : SMALL), centres: [], accent: ACCENT[LOOK.dark ? "dark" : "light"] });
  widget.setPadding(16, 16, 16, 16);
  addLabel(widget, title, { font: Font.semiboldSystemFont(14) });
  widget.addSpacer(4);
  addLabel(widget, detail, { colour: LOOK.ink2, lines: 5 });
  widget.addSpacer();
  return widget;
}

/** The one named in the widget's Parameter field, else the nearest. */
function pick(countdowns, name) {
  const wanted = (name ?? "").trim().toLowerCase();
  if (!wanted) return countdowns[0];
  return countdowns.find((one) => one.name.toLowerCase() === wanted) ?? countdowns.find((one) => one.name.toLowerCase().includes(wanted));
}

async function buildWidget(family, parameter, now) {
  const kept = cache();
  const message = (detail) => messageWidget(family, "Countdowns", detail);
  let data = kept.read();
  LOOK = lookOf(data ?? undefined);
  try {
    data = await fetchData();
    kept.write(data);
  } catch (error) {
    if (error instanceof HttpError && (error.status === 401 || error.status === 403)) return message("This widget was revoked. Copy the script again from Settings → Integrations in Habit.");
    if (!data) return message("Couldn't reach Habit. Trying again in a few minutes.");
    // Those whose day is over by now are left out: nobody has told the phone.
    data.countdowns = data.countdowns.filter((one) => daysBetween(now, momentOf(one)) >= 0);
  }
  LOOK = lookOf(data);
  const { countdowns, accent: picked = ACCENT } = data;
  const accent = picked[LOOK.dark ? "dark" : "light"];
  if (countdowns.length === 0) return message("Nothing to count down to. Add one in Habit, under Grow.");
  if (family === "medium") return mediumWidget(countdowns, now, accent);
  const one = pick(countdowns, parameter);
  return one ? smallWidget(one, now, accent) : message(`There's no countdown called “${parameter.trim()}”.`);
}

const inWidget = config.runsInWidget;
const widget = await buildWidget(inWidget ? config.widgetFamily : "medium", inWidget ? args.widgetParameter : null, new Date());
if (inWidget) Script.setWidget(widget);
else await widget.presentMedium();
Script.complete();
