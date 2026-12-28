// Runs the Scriptable widget in a sandbox with stand-ins for Scriptable's objects, and reads what it drew.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

const source = fs.readFileSync(path.resolve(import.meta.dirname, "../../integrations/scriptable/habit-widget.js"), "utf8");

type Item = { type: "text"; text: string } | { type: "spacer" } | Stack;
type Image = { strokes: { colour: string; points: number }[] };

class Stack {
  type = "stack" as const;
  items: Item[] = [];
  backgroundImage: Image | null = null;
  addStack() {
    const stack = new Stack();
    this.items.push(stack);
    return stack;
  }
  addText(text: string) {
    const item = { type: "text" as const, text };
    this.items.push(item);
    return item;
  }
  addSpacer() {
    this.items.push({ type: "spacer" });
  }
  layoutVertically() {}
  layoutHorizontally() {}
  centerAlignContent() {}
  setPadding() {}
}

function texts(stack: Stack): string[] {
  return stack.items.flatMap((item) => (item.type === "text" ? [item.text.trim()] : item.type === "stack" ? texts(item) : []));
}

function images(stack: Stack): Image[] {
  return stack.items.flatMap((item) => (item.type === "stack" ? [...(item.backgroundImage ? [item.backgroundImage] : []), ...images(item)] : []));
}

type Response = { status: number; body: unknown };
type Run = {
  widget: (Stack & { presented?: string }) | null;
  presented: (Stack & { presented?: string }) | null;
  requests: { url: string; headers: Record<string, string> }[];
  keychain: Map<string, string>;
};

const NOW = new Date(2026, 11, 20, 10, 30).getTime();

async function run({
  family = "medium",
  inWidget = true,
  token = "secret-token" as string | null,
  responses = {} as Record<string, Response>,
  alerts = [] as { choice: number; text?: string }[],
}): Promise<Run> {
  const result: Run = { widget: null, presented: null, requests: [], keychain: new Map(token ? [["habit-token", token]] : []) };

  class Widget extends Stack {
    presented?: string;
    url = "";
    refreshAfterDate: Date | null = null;
    presentSmall() {
      this.presented = "small";
      result.presented = this;
    }
    presentMedium() {
      this.presented = "medium";
      result.presented = this;
    }
  }
  class Color {
    constructor(public hex: string) {}
    static dynamic(light: Color) {
      return light;
    }
  }
  class DrawContext {
    size = null;
    opaque = true;
    respectScreenScale = true;
    private colour = "";
    private paths: number[] = [];
    private image: Image = { strokes: [] };
    setLineWidth() {}
    setStrokeColor(colour: Color) {
      this.colour = colour.hex;
    }
    addPath(p: { points: number }) {
      this.paths.push(p.points);
    }
    strokePath() {
      for (const points of this.paths) this.image.strokes.push({ colour: this.colour, points });
      this.paths = [];
    }
    getImage() {
      return this.image;
    }
  }
  class Path {
    points = 0;
    addLines(points: unknown[]) {
      this.points += points.length;
    }
  }
  class Request {
    headers: Record<string, string> = {};
    response: { statusCode: number } | null = null;
    timeoutInterval = 60;
    constructor(public url: string) {}
    async loadJSON() {
      result.requests.push({ url: this.url, headers: this.headers });
      const key = this.url.replace("https://habit.egorgrigorciuc.dev/api/v1", "");
      const reply = responses[key] ?? { status: 404, body: { error: "Not found" } };
      this.response = { statusCode: reply.status };
      return structuredClone(reply.body);
    }
  }
  const answers = [...alerts];
  class Alert {
    private text = "";
    title = "";
    message = "";
    addSecureTextField() {}
    addAction() {}
    addCancelAction() {}
    async present() {
      const answer = answers.shift();
      if (!answer) throw new Error("No answer for this alert");
      this.text = answer.text ?? "";
      return answer.choice;
    }
    textFieldValue() {
      return this.text;
    }
  }
  class FixedDate extends Date {
    constructor(...args: unknown[]) {
      if (args.length) super(...(args as [string]));
      else super(NOW);
    }
    static now() {
      return NOW;
    }
  }

  const context = vm.createContext({
    ListWidget: Widget,
    Color,
    Font: { systemFont: () => ({}), boldSystemFont: () => ({}), semiboldSystemFont: () => ({}) },
    DrawContext,
    Path,
    Point: class {},
    Size: class {},
    Request,
    Alert,
    Keychain: {
      contains: (key: string) => result.keychain.has(key),
      get: (key: string) => result.keychain.get(key),
      set: (key: string, value: string) => result.keychain.set(key, value),
    },
    Device: { isUsingDarkAppearance: () => false },
    Script: {
      setWidget: (widget: Widget) => {
        result.widget = widget;
      },
      complete: () => {},
    },
    config: { runsInWidget: inWidget, widgetFamily: family },
    Date: FixedDate,
    console,
  });
  await new vm.Script(`(async () => {\n${source}\n})()`).runInContext(context);
  return result;
}

const habit = (fields: Record<string, unknown>) => ({
  emoji: "",
  type: "check",
  target: 1,
  todayValue: 0,
  doneToday: false,
  weekProgress: null,
  ...fields,
});

const lesson = (fields: Record<string, unknown>) => ({
  moduleCode: "",
  title: "",
  room: "",
  status: "on",
  date: "2026-12-20",
  ...fields,
});

function today(fields: Record<string, unknown> = {}) {
  return {
    status: 200,
    body: {
      today: "2026-12-20",
      habits: [
        habit({ name: "Water", emoji: "💧", type: "count", target: 8, todayValue: 3 }),
        habit({ name: "Read", emoji: "📚", todayValue: 1, doneToday: true }),
        habit({ name: "Run", weekProgress: { done: 1, target: 3 } }),
        habit({ name: "No phone in bed", type: "quit" }),
      ],
      overdue: [{ title: "Pay rent", dueDate: "2026-12-19", dueTime: null }],
      dueToday: [
        { title: "Buy milk", dueDate: "2026-12-20", dueTime: null },
        { title: "Call GP", dueDate: "2026-12-20", dueTime: "15:00" },
      ],
      classes: [
        lesson({ moduleCode: "MA101", start: "09:00", end: "10:00" }),
        lesson({ moduleCode: "PH100", start: "11:00", end: "12:00", status: "cancelled" }),
        lesson({ moduleCode: "CS101", room: "B12", start: "14:00", end: "15:00" }),
      ],
      events: [],
      ...fields,
    },
  };
}

const wake = { status: 200, body: { next: { date: "2026-12-21", time: "07:00", wake: "07:00" } } };

describe("Scriptable widget", () => {
  it("shows a ring per habit, the next two tasks and the next class on the medium widget", async () => {
    const { widget, requests } = await run({ responses: { "/today": today(), "/sleep/wake-times": wake } });
    const shown = texts(widget!);
    expect(shown).toContain("1 of 3 habits · Wake 07:00");
    expect(shown).toEqual(expect.arrayContaining(["💧", "📚", "R", "Pay rent", "overdue", "Call GP", "15:00", "CS101 · B12", "14:00"]));
    expect(shown).not.toContain("Buy milk");
    expect(shown).not.toContain("N");
    const headers = { Authorization: "Bearer secret-token", Accept: "application/json" };
    expect(requests).toEqual([
      { url: "https://habit.egorgrigorciuc.dev/api/v1/today", headers },
      { url: "https://habit.egorgrigorciuc.dev/api/v1/sleep/wake-times", headers },
    ]);
  });

  it("draws how far along each habit is", async () => {
    const { widget } = await run({ responses: { "/today": today() } });
    const [water, read, run3] = images(widget!);
    expect(water.strokes).toEqual([
      { colour: "#dce2e5", points: 121 },
      { colour: "#0a8a82", points: 46 },
    ]);
    expect(read.strokes[1]).toEqual({ colour: "#0a8a82", points: 121 });
    expect(run3.strokes[1].points).toBe(41);
  });

  it("counts linked habits once, and gives one that isn't needed no ring", async () => {
    const linked = (fields: Record<string, unknown>) => habit({ streakGroup: 1, linkedDoneToday: false, ...fields });
    const open = await run({ responses: { "/today": today({ habits: [linked({ name: "Trading" }), linked({ name: "QuotePaid" })] }) } });
    expect(texts(open.widget!)).toEqual(expect.arrayContaining(["0 of 1 habits", "T", "Q"]));
    const done = await run({ responses: { "/today": today({ habits: [linked({ name: "Trading", doneToday: true }), linked({ name: "QuotePaid", linkedDoneToday: true })] }) } });
    expect(texts(done.widget!)).toContain("1 of 1 habits");
    expect(texts(done.widget!)).not.toContain("Q");
  });

  it("looks in the coming week for a class when none is left today", async () => {
    const { widget, requests } = await run({
      responses: {
        "/today": today({ classes: [lesson({ moduleCode: "MA101", start: "09:00", end: "10:00" })] }),
        "/classes?from=2026-12-21&to=2026-12-27": {
          status: 200,
          body: { classes: [lesson({ moduleCode: "CS102", date: "2026-12-22", start: "10:00", end: "11:00" }), lesson({ moduleCode: "CS101", date: "2026-12-21", start: "09:00", end: "10:00" })] },
        },
      },
    });
    expect(requests).toHaveLength(3);
    expect(texts(widget!)).toEqual(expect.arrayContaining(["CS101", "Tomorrow 09:00"]));
  });

  it("says a class is on now", async () => {
    const { widget } = await run({ responses: { "/today": today({ classes: [lesson({ moduleCode: "MA101", start: "10:00", end: "11:00" })] }) } });
    expect(texts(widget!)).toContain("Now until 11:00");
  });

  it("shows one ring for all habits and the first task on the small widget", async () => {
    const { widget } = await run({ family: "small", responses: { "/today": today(), "/sleep/wake-times": wake } });
    expect(texts(widget!)).toEqual(["Today", "Wake 07:00", "1/3", "Pay rent · overdue"]);
  });

  it("leaves the wake-up time out when it can't be read or isn't set", async () => {
    const missing = await run({ family: "small", responses: { "/today": today() } });
    expect(texts(missing.widget!)).toEqual(["Today", "1/3", "Pay rent · overdue"]);
    const unset = await run({ responses: { "/today": today(), "/sleep/wake-times": { status: 200, body: { next: { date: "2026-12-21", time: null, wake: null } } } } });
    expect(texts(unset.widget!)).toContain("1 of 3 habits");
  });

  it("asks for the token when there is none", async () => {
    const { widget, requests } = await run({ token: null });
    expect(texts(widget!).join(" ")).toContain("add your token");
    expect(requests).toEqual([]);
  });

  it("says when the token isn't accepted, and when the app can't be reached", async () => {
    const refused = await run({ responses: { "/today": { status: 401, body: { error: "Unauthorised" } } } });
    expect(texts(refused.widget!).join(" ")).toContain("token wasn't accepted");
    const down = await run({ responses: { "/today": { status: 502, body: {} } } });
    expect(texts(down.widget!).join(" ")).toContain("Couldn't reach Habit");
  });

  it("keeps the token pasted in the app in the Keychain, then shows the widget", async () => {
    const result = await run({ inWidget: false, token: null, alerts: [{ choice: 0, text: "  pasted-token " }], responses: { "/today": today() } });
    expect(result.keychain.get("habit-token")).toBe("pasted-token");
    expect(result.presented?.presented).toBe("small");
    expect(result.requests[0].headers.Authorization).toBe("Bearer pasted-token");
  });

  it("shows the size picked in the app", async () => {
    const result = await run({ inWidget: false, alerts: [{ choice: 1 }], responses: { "/today": today() } });
    expect(result.presented?.presented).toBe("medium");
  });

  it("keeps no token in the script", () => {
    expect(source).not.toMatch(/Bearer [A-Za-z0-9_-]{8,}/);
  });
});
