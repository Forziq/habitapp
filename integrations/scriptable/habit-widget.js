// Habit: today's habits, next tasks, next class and the next wake-up time as an iPhone Home Screen widget, for the Scriptable app.
// Small: one ring for today's habits and what's next. Medium: a ring per habit, up to two tasks and the next class.
// Your API token is kept in Scriptable's Keychain, never in this script: run the script once in Scriptable to add it.
/* global ListWidget, Color, Font, DrawContext, Path, Point, Size, Request, Keychain, Alert, Device, Script, config */

const BASE_URL = "https://habit.egorgrigorciuc.dev";
const TOKEN_KEY = "habit-token";
const REFRESH_MINUTES = 15;

const DARK = Device.isUsingDarkAppearance();
const COLOURS = {
  ground: Color.dynamic(new Color("#edf0f6"), new Color("#070a12")),
  ink: Color.dynamic(new Color("#0b1222"), new Color("#e8eef8")),
  ink2: Color.dynamic(new Color("#46526a"), new Color("#a3aec2")),
  accentText: Color.dynamic(new Color("#0369a1"), new Color("#3cc8ff")),
  danger: Color.dynamic(new Color("#b42318"), new Color("#ff8a7a")),
  // Drawn rings are pictures, which can't follow light and dark by themselves.
  ring: new Color(DARK ? "#3ccfc2" : "#0a8a82"),
  track: new Color(DARK ? "#2b3943" : "#dce2e5"),
};

class HttpError extends Error {
  constructor(status) {
    super(`HTTP ${status}`);
    this.status = status;
  }
}

/** "2026-12-20" for a local date. */
function dayOf(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function addDays(day, count) {
  const date = new Date(`${day}T12:00:00`);
  date.setDate(date.getDate() + count);
  return dayOf(date);
}

function timeOf(date) {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

async function getJson(path, token) {
  const request = new Request(`${BASE_URL}/api/v1${path}`);
  request.headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
  request.timeoutInterval = 20;
  const body = await request.loadJSON();
  const status = request.response?.statusCode ?? 0;
  if (status < 200 || status >= 300) throw new HttpError(status);
  return body;
}

/** Linked habits (the same streakGroup) count once: any of them done is enough. */
function countHabits(habits) {
  const groups = new Map();
  for (const habit of habits) {
    const key = habit.streakGroup == null ? habit : habit.streakGroup;
    groups.set(key, groups.get(key) || habit.doneToday);
  }
  return { done: [...groups.values()].filter(Boolean).length, total: groups.size };
}

/** How far along a habit is today, 0 to 1. */
function progressOf(habit) {
  if (habit.doneToday) return 1;
  if (habit.weekProgress && habit.weekProgress.target > 0) return Math.min(1, habit.weekProgress.done / habit.weekProgress.target);
  if (habit.type === "count" || habit.type === "duration") return habit.target > 0 ? Math.min(1, habit.todayValue / habit.target) : 0;
  return 0;
}

/** Overdue first, then by time, untimed last. */
function nextTasks(today) {
  const timed = (t) => t.dueTime ?? "99:99";
  const dueToday = [...today.dueToday].sort((a, b) => timed(a).localeCompare(timed(b)));
  return [...today.overdue, ...dueToday].map((task) => ({
    title: task.title,
    when: task.dueDate !== null && task.dueDate < today.today ? "overdue" : task.dueTime ?? "",
    overdue: task.dueDate !== null && task.dueDate < today.today,
  }));
}

/** The class on now or next: today's from /today, else the next week's. */
async function nextClass(today, token, now) {
  const nowDay = dayOf(now);
  const nowTime = timeOf(now);
  const notOver = (c) => c.status !== "cancelled" && (c.date > nowDay || (c.date === nowDay && c.end > nowTime));
  const byTime = (a, b) => `${a.date} ${a.start}`.localeCompare(`${b.date} ${b.start}`);
  const found = today.classes.filter(notOver).sort(byTime)[0];
  if (found) return found;
  const from = addDays(today.today, 1);
  const later = await getJson(`/classes?from=${from}&to=${addDays(from, 6)}`, token);
  return later.classes.filter(notOver).sort(byTime)[0] ?? null;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Now until 11:00", "14:00", "Tomorrow 09:00", "Mon 09:00" */
/** "Wake 07:00": the next morning's wake-up time, or null when it can't be read or isn't set. */
async function wakeLine(token) {
  try {
    const { next } = await getJson("/sleep/wake-times", token);
    return next && next.wake ? `Wake ${next.wake}` : null;
  } catch {
    return null;
  }
}

function classWhen(item, now) {
  const nowDay = dayOf(now);
  if (item.date === nowDay) return item.start <= timeOf(now) ? `Now until ${item.end}` : item.start;
  if (item.date === addDays(nowDay, 1)) return `Tomorrow ${item.start}`;
  return `${WEEKDAYS[new Date(`${item.date}T12:00:00`).getDay()]} ${item.start}`;
}

/** A ring as a picture: the track, then the done part clockwise from the top. */
function ringImage(progress, diameter, width) {
  const scale = 3;
  const size = diameter * scale;
  const line = width * scale;
  const draw = new DrawContext();
  draw.size = new Size(size, size);
  draw.opaque = false;
  draw.respectScreenScale = false;
  const radius = (size - line) / 2;
  const centre = size / 2;
  const arc = (fraction) => {
    const steps = Math.max(2, Math.ceil(120 * fraction));
    const points = [];
    for (let i = 0; i <= steps; i++) {
      const angle = -Math.PI / 2 + 2 * Math.PI * fraction * (i / steps);
      points.push(new Point(centre + radius * Math.cos(angle), centre + radius * Math.sin(angle)));
    }
    const path = new Path();
    path.addLines(points);
    return path;
  };
  draw.setLineWidth(line);
  draw.setStrokeColor(COLOURS.track);
  draw.addPath(arc(1));
  draw.strokePath();
  if (progress > 0) {
    draw.setStrokeColor(COLOURS.ring);
    draw.addPath(arc(progress));
    draw.strokePath();
  }
  return draw.getImage();
}

function addLabel(stack, text, { size = 12, weight = "regular", colour = COLOURS.ink, lines = 1 } = {}) {
  const label = stack.addText(text);
  label.font = weight === "bold" ? Font.boldSystemFont(size) : weight === "semibold" ? Font.semiboldSystemFont(size) : Font.systemFont(size);
  label.textColor = colour;
  label.lineLimit = lines;
  label.minimumScaleFactor = 0.8;
  return label;
}

/** A ring with something written in its middle. */
function addRing(stack, progress, diameter, width, centreText, fontSize) {
  const ring = stack.addStack();
  ring.size = new Size(diameter, diameter);
  ring.backgroundImage = ringImage(progress, diameter, width);
  ring.centerAlignContent();
  ring.addSpacer();
  addLabel(ring, centreText, { size: fontSize, weight: "semibold" });
  ring.addSpacer();
  return ring;
}

function addTaskLine(stack, task) {
  const row = stack.addStack();
  row.centerAlignContent();
  addLabel(row, task.title, { size: 12 });
  row.addSpacer();
  if (task.when) addLabel(row, ` ${task.when}`, { size: 11, colour: task.overdue ? COLOURS.danger : COLOURS.ink2 });
}

function addClassLine(stack, item, now) {
  const row = stack.addStack();
  row.centerAlignContent();
  const name = item.moduleCode || item.title;
  addLabel(row, item.room ? `${name} · ${item.room}` : name, { size: 12, colour: COLOURS.accentText });
  row.addSpacer();
  addLabel(row, ` ${classWhen(item, now)}`, { size: 11, colour: COLOURS.ink2 });
}

function newWidget() {
  const widget = new ListWidget();
  widget.backgroundColor = COLOURS.ground;
  widget.setPadding(14, 14, 14, 14);
  widget.url = BASE_URL;
  widget.refreshAfterDate = new Date(Date.now() + REFRESH_MINUTES * 60 * 1000);
  return widget;
}

function smallWidget(view) {
  const widget = newWidget();
  const header = widget.addStack();
  header.centerAlignContent();
  addLabel(header, "Today", { size: 13, weight: "bold" });
  header.addSpacer();
  if (view.wake) addLabel(header, view.wake, { size: 11, colour: COLOURS.ink2 });
  widget.addSpacer(6);
  const row = widget.addStack();
  row.addSpacer();
  addRing(row, view.total ? view.done / view.total : 0, 70, 8, view.total ? `${view.done}/${view.total}` : "–", 18);
  row.addSpacer();
  widget.addSpacer();
  if (view.tasks[0]) addLabel(widget, view.tasks[0].when ? `${view.tasks[0].title} · ${view.tasks[0].when}` : view.tasks[0].title, { size: 12, lines: 2 });
  else if (view.nextClass) addLabel(widget, `${view.nextClass.moduleCode || view.nextClass.title} · ${classWhen(view.nextClass, view.now)}`, { size: 12, colour: COLOURS.accentText, lines: 2 });
  else addLabel(widget, view.total && view.done === view.total ? "All done" : "No tasks left", { size: 12, colour: COLOURS.ink2 });
  return widget;
}

function mediumWidget(view) {
  const widget = newWidget();
  const header = widget.addStack();
  header.centerAlignContent();
  addLabel(header, "Today", { size: 13, weight: "bold" });
  header.addSpacer();
  const habits = view.total ? `${view.done} of ${view.total} habits` : "No habits today";
  addLabel(header, view.wake ? `${habits} · ${view.wake}` : habits, { size: 12, colour: COLOURS.ink2 });
  widget.addSpacer(8);

  if (view.habits.length) {
    const rings = widget.addStack();
    rings.spacing = 8;
    for (const habit of view.habits.slice(0, 6)) addRing(rings, progressOf(habit), 36, 4, habit.emoji || habit.name.slice(0, 1), 15);
    if (view.habits.length > 6) addLabel(rings, `+${view.habits.length - 6}`, { size: 12, colour: COLOURS.ink2 });
    widget.addSpacer(8);
  }

  const lines = widget.addStack();
  lines.layoutVertically();
  lines.spacing = 3;
  const taskRows = view.nextClass ? 2 : 3;
  for (const task of view.tasks.slice(0, taskRows)) addTaskLine(lines, task);
  if (!view.tasks.length) addLabel(lines, "No tasks left", { size: 12, colour: COLOURS.ink2 });
  if (view.nextClass) addClassLine(lines, view.nextClass, view.now);
  widget.addSpacer();
  return widget;
}

function messageWidget(title, detail) {
  const widget = newWidget();
  addLabel(widget, title, { size: 13, weight: "bold" });
  widget.addSpacer(4);
  addLabel(widget, detail, { size: 12, colour: COLOURS.ink2, lines: 4 });
  widget.addSpacer();
  widget.refreshAfterDate = new Date(Date.now() + 5 * 60 * 1000);
  return widget;
}

async function askForToken() {
  const alert = new Alert();
  alert.title = "Habit token";
  alert.message = "Paste an API token with read access (Settings → Integrations in Habit). It's kept in Scriptable's Keychain.";
  alert.addSecureTextField("Token", "");
  alert.addAction("Save");
  alert.addCancelAction("Cancel");
  if ((await alert.present()) === -1) return null;
  const token = alert.textFieldValue(0).trim();
  if (!token) return null;
  Keychain.set(TOKEN_KEY, token);
  return token;
}

/** In the app: add or change the token, or look at either size. */
async function chooseInApp() {
  const alert = new Alert();
  alert.title = "Habit widget";
  alert.addAction("Show small");
  alert.addAction("Show medium");
  alert.addAction("Change token");
  alert.addCancelAction("Cancel");
  const choice = await alert.present();
  if (choice === 2) {
    await askForToken();
    return "small";
  }
  return choice === 1 ? "medium" : choice === 0 ? "small" : null;
}

async function buildWidget(family, token, now) {
  if (!token) return messageWidget("Habit", "Open this script in Scriptable to add your token.");
  try {
    const today = await getJson("/today", token);
    // One that isn't needed, because a linked habit is done, has no ring.
    const habits = today.habits.filter((h) => h.type !== "quit" && (h.doneToday || !h.linkedDoneToday));
    const view = {
      now,
      habits,
      ...countHabits(habits),
      tasks: nextTasks(today),
      nextClass: await nextClass(today, token, now),
      wake: await wakeLine(token),
    };
    return family === "medium" ? mediumWidget(view) : smallWidget(view);
  } catch (error) {
    if (error instanceof HttpError && (error.status === 401 || error.status === 403)) {
      return messageWidget("Habit", "The token wasn't accepted. Run this script in Scriptable to change it.");
    }
    return messageWidget("Habit", "Couldn't reach Habit. Trying again in a few minutes.");
  }
}

async function main() {
  const hasToken = Keychain.contains(TOKEN_KEY);
  if (config.runsInWidget) {
    Script.setWidget(await buildWidget(config.widgetFamily, hasToken ? Keychain.get(TOKEN_KEY) : null, new Date()));
    Script.complete();
    return;
  }
  const family = hasToken ? await chooseInApp() : (await askForToken()) && "small";
  if (family && Keychain.contains(TOKEN_KEY)) {
    const widget = await buildWidget(family, Keychain.get(TOKEN_KEY), new Date());
    await (family === "medium" ? widget.presentMedium() : widget.presentSmall());
  }
  Script.complete();
}

await main();
