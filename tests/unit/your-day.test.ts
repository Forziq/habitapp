import { describe, expect, it } from "vitest";
import { isBestNow, orderTop, pickTop } from "@/lib/top-three";
import { axisMinutes, newYorkOpen, sleepBy, yourDay, type DayInput } from "@/lib/your-day";

const input = (over: Partial<DayInput> = {}): DayInput => ({
  clock: { time: "11:20" },
  dayEndHour: 4,
  wake: null,
  sleep: null,
  events: [],
  items: [],
  focus: null,
  tradingOpen: null,
  ...over,
});
const states = (over: Partial<DayInput>) => Object.fromEntries(yourDay(input(over)).pills.map((p) => [p.label, p.state]));

describe("Your day", () => {
  it("gives every kind of pill its state", () => {
    expect(
      states({
        wake: "07:00",
        sleep: "23:15",
        events: [
          { key: "a", label: "Statistics", start: "09:00", end: "10:00" },
          { key: "b", label: "Databases", start: "11:00", end: "13:00" },
          { key: "c", label: "Accounting", start: "14:00", end: "16:00" },
        ],
        items: [
          { key: "d", label: "Gym", time: "07:40", done: true },
          { key: "e", label: "Stretch", time: "08:00", done: false },
          { key: "f", label: "Essay", time: "12:00", done: false, now: true },
        ],
        tradingOpen: "14:30",
      }),
    ).toEqual({ Wake: "past", Gym: "done", Stretch: "planned", Statistics: "past", Databases: "current", Essay: "current", Accounting: "neutral", "NY open": "trading", Sleep: "neutral" });
    expect(states({ clock: { time: "16:00" }, tradingOpen: "14:30" })).toEqual({ "NY open": "past" });
  });

  it("runs from 07 to midnight, and further when something needs it", () => {
    expect(yourDay(input())).toMatchObject({ from: 7, to: 24, lanes: 2, pills: [] });
    expect(yourDay(input({ wake: "06:45" })).from).toBe(6);
    expect(yourDay(input({ clock: { time: "05:10" } })).from).toBe(5);
    expect(yourDay(input({ sleep: "01:15" })).to).toBe(27);
    // 01:30 at night is late in the day, not early.
    expect(yourDay(input({ clock: { time: "01:30" }, events: [{ key: "a", label: "Film", start: "20:00", end: "22:00" }] }))).toMatchObject({ from: 7, to: 26, pills: [{ state: "past" }] });
  });

  it("starts what began yesterday at the day's start and ends what runs on at midnight", () => {
    const [trip] = yourDay(input({ events: [{ key: "a", label: "Trip", start: null, end: null }] })).pills;
    expect(trip).toMatchObject({ start: 240, end: 1440, state: "current" });
    expect(yourDay(input({ events: [{ key: "a", label: "Gig", start: "21:00", end: "00:00" }] })).pills[0].end).toBe(1440);
  });

  it("never lets two labels run into each other", () => {
    const at = (key: string, start: string, end: string) => ({ key, label: "Operating systems", start, end });
    const day = yourDay(input({ events: [at("a", "12:00", "12:30"), at("b", "12:10", "13:00"), at("c", "12:20", "13:00"), at("d", "15:30", "16:00")] }));
    expect(day.pills.map((p) => p.lane)).toEqual([0, 1, 2, 0]);
    expect(day.lanes).toBe(3);
    // A short pill still needs the room of its label.
    expect(yourDay(input({ events: [at("a", "12:00", "12:10"), at("b", "12:15", "12:30")] })).pills.map((p) => p.lane)).toEqual([0, 1]);
  });

  it("puts the small hours after midnight on the axis", () => {
    expect(axisMinutes("07:00", 4)).toBe(420);
    expect(axisMinutes("01:00", 4)).toBe(1500);
    expect(axisMinutes("01:00", 0)).toBe(60);
  });

  it("works back five cycles from the wake-up", () => {
    expect(sleepBy("07:00", 15)).toBe("23:15");
    expect(sleepBy("09:00", 15)).toBe("01:15");
  });
});

describe("Top 3 rules", () => {
  const task = (name: string, energy: "low" | "okay" | "high" | null = null, completed = false) => ({ name, energy, completed });
  const names = (list: { name: string }[]) => list.map((t) => t.name);

  it("uses the choice, and what's due only without one", () => {
    expect(pickTop([], [1, 2, 3, 4])).toEqual({ tasks: [1, 2, 3], chosen: false });
    expect(pickTop([9], [1, 2, 3, 4])).toEqual({ tasks: [9], chosen: true });
    expect(pickTop([], [])).toEqual({ tasks: [], chosen: false });
  });

  it("puts tasks that match the energy first and done ones last", () => {
    const list = [task("done", "low", true), task("hard", "high"), task("plain"), task("easy", "low")];
    expect(names(orderTop(list, null))).toEqual(["hard", "plain", "easy", "done"]);
    expect(names(orderTop(list, "low"))).toEqual(["easy", "hard", "plain", "done"]);
    expect(names(orderTop(list, "okay"))).toEqual(["plain", "hard", "easy", "done"]);
  });

  it("marks the first as best now only when it matches", () => {
    expect(isBestNow(task("easy", "low"), 0, "low")).toBe(true);
    expect(isBestNow(task("plain"), 0, "okay")).toBe(true);
    expect(isBestNow(task("hard", "high"), 0, "low")).toBe(false);
    expect(isBestNow(task("easy", "low"), 1, "low")).toBe(false);
    expect(isBestNow(task("easy", "low"), 0, null)).toBe(false);
  });
});

describe("When New York opens", () => {
  it.each([
    ["2027-01-15", "14:30", "both on winter time"],
    ["2027-03-12", "14:30", "the last trading day before New York changes"],
    ["2027-03-15", "13:30", "only New York is on summer time"],
    ["2027-03-26", "13:30", "the last trading day before Dublin changes"],
    ["2027-03-29", "14:30", "both on summer time"],
    ["2027-10-29", "14:30", "the last trading day before Dublin changes back"],
    ["2027-11-01", "13:30", "only Dublin is back on winter time"],
    ["2027-11-05", "13:30", "the last trading day before New York changes back"],
    ["2027-11-08", "14:30", "both on winter time again"],
  ])("on %s it's %s: %s", (date, time) => {
    expect(newYorkOpen(date, "14:30")).toBe(time);
  });

  it("moves whatever usual time is set, also over midnight", () => {
    expect(newYorkOpen("2027-03-15", "15:00")).toBe("14:00");
    expect(newYorkOpen("2027-03-15", "00:15")).toBe("23:15");
  });
});
