// Runs the countdown widget in a sandbox with stand-ins for Scriptable's objects, and reads what it drew.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

const source = fs.readFileSync(path.resolve(import.meta.dirname, "../../integrations/scriptable/countdown-widget.js"), "utf8");
const NOW = new Date(2026, 11, 23, 10, 30).getTime();

type Item = { text: string } | { date: number; timer: boolean } | Stack | null;
class Stack {
  items: Item[] = [];
  addStack() {
    const stack = new Stack();
    this.items.push(stack);
    return stack;
  }
  addText(text: string) {
    const item = { text, centerAlignText() {} };
    this.items.push(item);
    return item;
  }
  addDate(date: Date) {
    const item = { date: date.getTime(), timer: false, applyTimerStyle: () => void (item.timer = true), centerAlignText() {} };
    this.items.push(item);
    return item;
  }
  addSpacer() {}
  layoutVertically() {}
  centerAlignContent() {}
  setPadding() {}
}
const read = (stack: Stack): string[] => stack.items.flatMap((item) => (item === null ? [] : item instanceof Stack ? read(item) : "text" in item ? [item.text] : [item.timer ? `timer to ${new Date(item.date).getHours()}:${String(new Date(item.date).getMinutes()).padStart(2, "0")}` : "date"]));

type Answer = { status: number; body?: unknown } | "offline";
async function run({ family = "small", parameter = null as string | null, answer, files = new Map<string, string>(), phoneIsDark = false }: { family?: string; parameter?: string | null; answer: Answer; files?: Map<string, string>; phoneIsDark?: boolean }) {
  let shown: Stack | null = null;
  /** The points of each ring's filled part: the more there are, the fuller it is. */
  const drawn: number[] = [];
  const requests: { url: string; headers: Record<string, string> }[] = [];
  class FakeDate extends Date {
    constructor(...args: unknown[]) {
      super(...((args.length === 0 ? [NOW] : args) as [number]));
    }
    static now = () => NOW;
  }
  const context = vm.createContext({
    ListWidget: class extends Stack {},
    Color: class {
      constructor(public hex: string) {}
    },
    Point: class {},
    Rect: class {},
    Size: class {},
    Path: class {
      move() {}
      addCurve() {}
      addLines(points: unknown[]) {
        drawn.push(points.length);
      }
    },
    DrawContext: class {
      setFillColor() {}
      setStrokeColor() {}
      setLineWidth() {}
      addPath() {}
      strokePath() {}
      fillRect() {}
      fillEllipse() {}
      strokeEllipse() {}
      getImage() {}
    },
    Device: { isUsingDarkAppearance: () => phoneIsDark },
    Font: { semiboldSystemFont: () => null, systemFont: () => null, mediumSystemFont: () => null, semiboldRoundedSystemFont: () => null },
    Request: class {
      headers: Record<string, string> = {};
      response: { statusCode: number } | null = null;
      constructor(public url: string) {}
      async loadJSON() {
        requests.push({ url: this.url, headers: this.headers });
        if (answer === "offline") throw new Error("offline");
        this.response = { statusCode: answer.status };
        return answer.body;
      }
    },
    FileManager: { local: () => ({ documentsDirectory: () => "docs", joinPath: (a: string, b: string) => `${a}/${b}`, fileExists: (p: string) => files.has(p), readString: (p: string) => files.get(p), writeString: (p: string, text: string) => files.set(p, text) }) },
    Script: { setWidget: (widget: Stack) => void (shown = widget), complete: () => {} },
    config: { runsInWidget: true, widgetFamily: family },
    args: { widgetParameter: parameter },
    Date: FakeDate,
  });
  await vm.runInContext(`(async () => {${source}\n})()`, context);
  return { texts: read(shown!), requests, files, drawn, ground: (shown as unknown as { backgroundColor: { hex: string } }).backgroundColor.hex };
}

const COUNTDOWNS = [
  { name: "Flight home", date: "2026-12-24", time: "06:15", format: "live" },
  { name: "New Year", date: "2027-01-01", time: null, format: "days" },
  { name: "Summer", date: "2027-06-26", time: null, format: "months" },
  { name: "Too many", date: "2027-07-01", time: null, format: "days" },
];
const ok = { status: 200, body: { countdowns: COUNTDOWNS } };

describe("the countdown widget", () => {
  it("has no token in the repo", () => {
    expect(source).toContain('const TOKEN = "PASTE_TOKEN_HERE";');
  });
  it("shows the nearest, which iOS counts down in its last 24 hours", async () => {
    const { texts, requests } = await run({ answer: ok });
    expect(texts).toEqual(["timer to 6:15", "Flight home", "Thu 24 Dec, 06:15"]);
    expect(requests).toEqual([{ url: "https://habit.egorgrigorciuc.dev/api/widget/countdowns", headers: { Authorization: "Bearer PASTE_TOKEN_HERE", Accept: "application/json" } }]);
  });
  it("shows the one named in its parameter", async () => {
    expect((await run({ answer: ok, parameter: " summer " })).texts).toEqual(["6", "months", "3", "days", "Summer", "Sat 26 Jun"]);
    expect((await run({ answer: ok, parameter: "Easter" })).texts.join(" ")).toContain("no countdown called “Easter”");
  });
  it("has room for three on a medium one", async () => {
    expect((await run({ answer: ok, family: "medium" })).texts).toEqual(["timer to 6:15", "Flight home", "Thu 24 Dec, 06:15", "9", "days", "New Year", "Fri 1 Jan", "6", "months", "3", "days", "Summer", "Sat 26 Jun"]);
  });
  it("fills the ring by how much of the wait is over, and says Today once it is", async () => {
    const one = (since: string, date: string) => run({ answer: { status: 200, body: { countdowns: [{ name: "Trip", date, time: null, format: "days", since }] } } });
    const [new_, half, over] = await Promise.all([one("2026-12-23", "2027-01-23"), one("2026-11-23", "2027-01-23"), one("2026-11-23", "2026-12-23")]);
    expect(new_.drawn[0]).toBeLessThan(half.drawn[0]);
    expect(half.drawn[0]).toBeLessThan(over.drawn[0]);
    expect(over.texts).toEqual(["Today", "Trip", "Wed 23 Dec"]);
  });
  it("takes the app's theme over what the phone says, also offline, and only asks the phone when the app follows it", async () => {
    const themed = (theme: string, darkStyle = "black") => ({ status: 200, body: { ...ok.body, theme, darkStyle } });
    const { ground, files } = await run({ answer: themed("dark") });
    expect(ground).toBe("#000000");
    expect((await run({ answer: "offline", files })).ground).toBe("#000000");
    expect((await run({ answer: { status: 401 }, files })).ground).toBe("#000000");
    expect((await run({ answer: themed("dark", "graphite") })).ground).toBe("#070a12");
    expect((await run({ answer: themed("light"), phoneIsDark: true })).ground).toBe("#edf0f6");
    expect((await run({ answer: themed("system"), phoneIsDark: true })).ground).toBe("#000000");
    expect((await run({ answer: themed("system") })).ground).toBe("#edf0f6");
  });
  it("gives the year of one that is more than a year away", async () => {
    expect((await run({ answer: { status: 200, body: { countdowns: [{ name: "Graduation", date: "2029-11-02", time: null, format: "days", since: "2026-12-23" }] } }, family: "medium" })).texts).toEqual(["1045", "days", "Graduation", "2 Nov 2029"]);
  });
  it("keeps the last answer for when it's offline, without what is over", async () => {
    const { files } = await run({ answer: ok });
    expect((await run({ answer: "offline", files })).texts).toContain("Flight home");
    files.set("docs/habit-countdowns-2.json", JSON.stringify({ countdowns: [{ ...COUNTDOWNS[1], date: "2026-12-22" }, COUNTDOWNS[2]] }));
    expect((await run({ answer: "offline", files })).texts).toContain("Summer");
    expect((await run({ answer: "offline" })).texts.join(" ")).toContain("Couldn't reach Habit");
  });
  it("says when it was revoked, or has nothing to show", async () => {
    expect((await run({ answer: { status: 401 } })).texts.join(" ")).toContain("was revoked");
    expect((await run({ answer: { status: 200, body: { countdowns: [] } } })).texts.join(" ")).toContain("Nothing to count down to");
  });
});
