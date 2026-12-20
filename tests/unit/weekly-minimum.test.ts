import { describe, expect, it } from "vitest";
import { dayFor } from "@/lib/day";
import { streaks, weekStanding, type HabitRule } from "@/lib/habits";

const threeAWeek: HabitRule = { type: "check", target: 1, schedule: "weekly", weekdays: 0b1111111, perWeek: 3 };
const logsOf = (dates: string[]) => new Map(dates.map((d) => [d, 1]));
// Mon 7 to Sun 13 Dec 2026.
const SINCE = "2026-01-01";

describe("a weekly minimum", () => {
  it("shows as 0 of 3 early in the week, not yet a must", () => {
    expect(weekStanding(threeAWeek, logsOf([]), "2026-12-07", {}, SINCE)).toEqual({ done: 0, target: 3, needed: 3, daysLeft: 7, state: "open" });
  });

  it("becomes a must when the days left equal the ticks still needed", () => {
    const logs = logsOf(["2026-12-08"]);
    expect(weekStanding(threeAWeek, logs, "2026-12-11", {}, SINCE).state).toBe("open"); // Fri: 2 needed, 3 days left
    expect(weekStanding(threeAWeek, logs, "2026-12-12", {}, SINCE)).toEqual({ done: 1, target: 3, needed: 2, daysLeft: 2, state: "must" });
    // Can't be met any more: still a must, so it isn't forgotten.
    expect(weekStanding(threeAWeek, logs, "2026-12-13", {}, SINCE)).toMatchObject({ needed: 2, daysLeft: 1, state: "must" });
  });

  it("keeps today's state when today's tick is the one that was needed", () => {
    const logs = logsOf(["2026-12-08", "2026-12-12"]);
    // Ticked on Sat, a must day: it stays a must (done) rather than jumping to the bonus place.
    expect(weekStanding(threeAWeek, logs, "2026-12-12", {}, SINCE)).toEqual({ done: 2, target: 3, needed: 2, daysLeft: 2, state: "must" });
  });

  it("is a bonus once the minimum was met on an earlier day", () => {
    const logs = logsOf(["2026-12-07", "2026-12-08", "2026-12-09"]);
    expect(weekStanding(threeAWeek, logs, "2026-12-10", {}, SINCE)).toMatchObject({ done: 3, needed: 0, state: "met" });
    logs.set("2026-12-10", 1);
    expect(weekStanding(threeAWeek, logs, "2026-12-10", {}, SINCE)).toMatchObject({ done: 4, needed: 0, state: "met" });
  });

  it("is a must on the day the minimum is reached late", () => {
    const logs = logsOf(["2026-12-07", "2026-12-08", "2026-12-13"]);
    expect(weekStanding(threeAWeek, logs, "2026-12-13", {}, SINCE)).toMatchObject({ done: 3, needed: 1, state: "must" });
  });

  it("lowers the target by a skip, and leaves paused days out of the days left", () => {
    const skipped = new Set(["2026-12-07"]);
    expect(weekStanding(threeAWeek, logsOf([]), "2026-12-12", { skipped }, SINCE)).toMatchObject({ target: 2, needed: 2, daysLeft: 2, state: "must" });
    const pauses = [{ from: "2026-12-12", to: "2026-12-13" }];
    expect(weekStanding(threeAWeek, logsOf(["2026-12-08"]), "2026-12-10", { pauses }, SINCE)).toMatchObject({ target: 3, needed: 2, daysLeft: 2, state: "must" });
  });

  it("only asks for the days the habit has existed in its first week", () => {
    expect(weekStanding(threeAWeek, logsOf([]), "2026-12-12", {}, "2026-12-12")).toMatchObject({ target: 2, needed: 2, daysLeft: 2, state: "must" });
    expect(weekStanding(threeAWeek, logsOf([]), "2026-12-13", {}, "2026-12-13")).toMatchObject({ target: 1, needed: 1, daysLeft: 1, state: "must" });
  });

  it("follows the week start setting", () => {
    // Week from Sun 6 Dec: Sat 12 Dec is its last day.
    const logs = logsOf(["2026-12-06", "2026-12-08"]);
    expect(weekStanding(threeAWeek, logs, "2026-12-12", { weekStart: "sunday" }, SINCE)).toMatchObject({ done: 2, needed: 1, daysLeft: 1, state: "must" });
    expect(weekStanding(threeAWeek, logs, "2026-12-12", { weekStart: "monday" }, SINCE)).toMatchObject({ done: 1, daysLeft: 2, state: "must" });
  });

  it("counts weeks that met the minimum; extra ticks never hurt", () => {
    const logs = logsOf([
      "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", // 5 of 3
      "2026-11-30", "2026-12-01", "2026-12-06", // 3 of 3
      "2026-12-07", // this week, still open
    ]);
    expect(streaks(threeAWeek, logs, "2026-12-10", {}, SINCE)).toEqual({ current: 2, best: 2 });
    // A week below the minimum ends the run once it is over.
    logs.delete("2026-12-06");
    expect(streaks(threeAWeek, logs, "2026-12-10", {}, SINCE)).toEqual({ current: 0, best: 1 });
  });

  it("counts the habit's first, shorter week when its smaller target was met", () => {
    // Added on Sat 5 Dec: that week only had 2 days.
    const logs = logsOf(["2026-12-05", "2026-12-06"]);
    expect(streaks(threeAWeek, logs, "2026-12-07", {}, "2026-12-05")).toEqual({ current: 1, best: 1 });
  });
});

describe("weeks and the 04:00 day end", () => {
  it("counts Monday before 04:00 as the last day of the week before", () => {
    // 03:30 on Mon 14 Dec in Dublin (GMT) is still Sunday in the app.
    const today = dayFor(new Date("2026-12-14T03:30:00Z"), 4);
    expect(today).toBe("2026-12-13");
    expect(weekStanding(threeAWeek, logsOf(["2026-12-08"]), today, {}, SINCE)).toMatchObject({ daysLeft: 1, state: "must" });
    const after = dayFor(new Date("2026-12-14T04:00:00Z"), 4);
    expect(weekStanding(threeAWeek, logsOf(["2026-12-08"]), after, {}, SINCE)).toMatchObject({ done: 0, daysLeft: 7, state: "open" });
  });

  it("keeps whole weeks over the clock changes", () => {
    // Clocks go forward on Sun 28 Mar 2027 at 01:00 UTC; 03:30 IST is 02:30 UTC.
    const spring = dayFor(new Date("2027-03-29T02:30:00Z"), 4);
    expect(spring).toBe("2027-03-28");
    expect(weekStanding(threeAWeek, logsOf(["2027-03-22", "2027-03-24"]), spring, {}, SINCE)).toMatchObject({ needed: 1, daysLeft: 1, state: "must" });
    // Clocks go back on Sun 25 Oct 2026; 03:59 GMT on Mon 26 Oct is still Sunday.
    const autumn = dayFor(new Date("2026-10-26T03:59:00Z"), 4);
    expect(autumn).toBe("2026-10-25");
    const logs = logsOf(["2026-10-19", "2026-10-21", "2026-10-25"]);
    expect(streaks(threeAWeek, logs, autumn, {}, SINCE)).toEqual({ current: 1, best: 1 });
  });
});
