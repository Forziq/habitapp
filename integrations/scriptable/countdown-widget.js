// Countdowns from Habit as an iPhone Home Screen widget, for the Scriptable app.
// Small: the nearest one, or the one whose name is in the widget's Parameter field. Medium: up to three.
// Copy it from Settings → Integrations → Countdown widget: the token is filled in there. It can only read
// the names, dates and times of your countdowns.
/* global ListWidget, Color, Font, Request, FileManager, Script, config, args */

const BASE_URL = "https://habit.egorgrigorciuc.dev";
const TOKEN = "PASTE_TOKEN_HERE";
const PAGE = "/grow/countdowns";
const CACHE = "habit-countdowns.json";
const REFRESH_MINUTES = 15;
const DAY_MS = 86400000;
const MEDIUM_ROWS = 3;

const COLOURS = {
  ground: Color.dynamic(new Color("#edf0f6"), new Color("#070a12")),
  ink: Color.dynamic(new Color("#0b1222"), new Color("#e8eef8")),
  ink2: Color.dynamic(new Color("#46526a"), new Color("#a3aec2")),
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

class HttpError extends Error {
  constructor(status) {
    super(`HTTP ${status}`);
    this.status = status;
  }
}

async function fetchCountdowns() {
  const request = new Request(`${BASE_URL}/api/widget/countdowns`);
  request.headers = { Authorization: `Bearer ${TOKEN}`, Accept: "application/json" };
  request.timeoutInterval = 20;
  const body = await request.loadJSON();
  const status = request.response?.statusCode ?? 0;
  if (status < 200 || status >= 300) throw new HttpError(status);
  return body.countdowns;
}

/** The last answer, kept on the phone for when it's offline. */
function cache() {
  const files = FileManager.local();
  const path = files.joinPath(files.documentsDirectory(), CACHE);
  return {
    read: () => (files.fileExists(path) ? JSON.parse(files.readString(path)) : null),
    write: (countdowns) => files.writeString(path, JSON.stringify(countdowns)),
  };
}

const midnight = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const momentOf = ({ date, time }) => new Date(`${date}T${time ?? "00:00"}:00`);
/** Calendar days: midday to midday, so a change of the clocks doesn't cut one short. */
const daysBetween = (from, to) => Math.round((midnight(to).getTime() - midnight(from).getTime()) / DAY_MS);
const plural = (count, one) => `${count} ${one}${count === 1 ? "" : "s"}`;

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

/** "Today", "12 days" or "2 months, 3 days". */
function wordsOf(one, now) {
  const at = momentOf(one);
  if (at <= now) return "Today";
  const days = daysBetween(now, at);
  if (one.format !== "months") return plural(days, "day");
  const left = monthsBetween(midnight(now), at);
  return [left.months > 0 && plural(left.months, "month"), (left.days > 0 || left.months === 0) && plural(left.days, "day")].filter(Boolean).join(", ");
}

/** What is left. In its last 24 hours iOS counts it down by itself, so it's right between two refreshes. */
function addLeft(stack, one, now, size) {
  const at = momentOf(one);
  const ticks = at > now && at.getTime() - now.getTime() < DAY_MS;
  const label = ticks ? stack.addDate(at) : stack.addText(wordsOf(one, now));
  if (ticks) label.applyTimerStyle();
  label.font = Font.semiboldSystemFont(size);
  label.textColor = COLOURS.ink;
  label.lineLimit = ticks ? 1 : 2;
  label.minimumScaleFactor = 0.6;
}

function addLabel(stack, text, { size = 12, bold = false, colour = COLOURS.ink, lines = 1 } = {}) {
  const label = stack.addText(text);
  label.font = bold ? Font.semiboldSystemFont(size) : Font.systemFont(size);
  label.textColor = colour;
  label.lineLimit = lines;
  label.minimumScaleFactor = 0.8;
}

function dateLine({ date, time }) {
  const [, month, day] = date.split("-").map(Number);
  return [`${day} ${MONTHS[month - 1]}`, time].filter(Boolean).join(", ");
}

function newWidget() {
  const widget = new ListWidget();
  widget.backgroundColor = COLOURS.ground;
  widget.setPadding(16, 16, 16, 16);
  widget.url = BASE_URL + PAGE;
  widget.refreshAfterDate = new Date(Date.now() + REFRESH_MINUTES * 60 * 1000);
  return widget;
}

function smallWidget(one, now) {
  const widget = newWidget();
  addLabel(widget, one.name, { size: 14, bold: true, lines: 2 });
  widget.addSpacer();
  addLeft(widget, one, now, 28);
  widget.addSpacer(4);
  addLabel(widget, dateLine(one), { colour: COLOURS.ink2 });
  return widget;
}

function mediumWidget(countdowns, now) {
  const widget = newWidget();
  countdowns.slice(0, MEDIUM_ROWS).forEach((one, index) => {
    if (index > 0) widget.addSpacer();
    const row = widget.addStack();
    row.centerAlignContent();
    const words = row.addStack();
    words.layoutVertically();
    addLabel(words, one.name, { size: 14, bold: true });
    addLabel(words, dateLine(one), { size: 11, colour: COLOURS.ink2 });
    row.addSpacer();
    addLeft(row, one, now, 18);
  });
  if (countdowns.length < MEDIUM_ROWS) widget.addSpacer();
  return widget;
}

function messageWidget(title, detail) {
  const widget = newWidget();
  addLabel(widget, title, { size: 13, bold: true });
  widget.addSpacer(4);
  addLabel(widget, detail, { colour: COLOURS.ink2, lines: 5 });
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
  let countdowns;
  try {
    countdowns = await fetchCountdowns();
    kept.write(countdowns);
  } catch (error) {
    if (error instanceof HttpError && (error.status === 401 || error.status === 403)) return messageWidget("Countdowns", "This widget was revoked. Copy the script again from Settings → Integrations in Habit.");
    // Those whose day is over by now are left out: nobody has told the phone.
    countdowns = kept.read()?.filter((one) => daysBetween(now, momentOf(one)) >= 0);
    if (!countdowns) return messageWidget("Countdowns", "Couldn't reach Habit. Trying again in a few minutes.");
  }
  if (countdowns.length === 0) return messageWidget("Countdowns", "Nothing to count down to. Add one in Habit, under Grow.");
  if (family === "medium") return mediumWidget(countdowns, now);
  const one = pick(countdowns, parameter);
  return one ? smallWidget(one, now) : messageWidget("Countdowns", `There's no countdown called “${parameter.trim()}”.`);
}

const inWidget = config.runsInWidget;
const widget = await buildWidget(inWidget ? config.widgetFamily : "medium", inWidget ? args.widgetParameter : null, new Date());
if (inWidget) Script.setWidget(widget);
else await widget.presentMedium();
Script.complete();
