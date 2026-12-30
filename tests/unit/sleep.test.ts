import { describe, expect, it } from "vitest";
import { bedtime, estimatedSleep, estimateWords, formatSleep, nextWake, type BedtimeInput } from "@/lib/sleep";

// Winter: Dublin is on UTC. Summer: UTC+1.
const winter = (time: string, date = "2026-12-21") => new Date(`${date}T${time}:00Z`);

function calc(now: Date, wakeDate: string, wakeTime: string | null, extra: Partial<BedtimeInput> = {}) {
  return bedtime({ now, wakeDate, wakeTime, firstClass: null, fallAsleepMin: 15, ...extra });
}
const words = (...input: Parameters<typeof calc>) => calc(...input).choices.map((choice) => choice.words);

describe("bedtime with a wake-up time", () => {
  it("gives the last whole cycle that ends by it, and the next one", () => {
    const { choices, prompt } = calc(winter("23:15"), "2026-12-22", "07:00");
    expect(choices).toHaveLength(2);
    expect(choices[0]).toMatchObject({ time: "07:00", date: "2026-12-22", cycles: 5, sleepMinutes: 450, length: "7h 30m", words: "07:00 · 7h 30m", afterClass: false });
    expect(choices[0].at.toISOString()).toBe("2026-12-22T07:00:00.000Z");
    expect(choices[1]).toMatchObject({ time: "08:30", cycles: 6, sleepMinutes: 540, words: "08:30 · 9h, 1h 30m after 07:00" });
    expect(prompt).toBe("Up by 07:00. Which alarm?");
  });

  // Egor's own nights, 20 minutes to fall asleep and up by 09:00.
  it.each([
    ["2026-12-25", "01:16", ["07:36 · 6h", "09:06 · 7h 30m, 6 min after 09:00"]],
    ["2026-12-26", "01:38", ["07:58 · 6h", "09:28 · 7h 30m, 28 min after 09:00"]],
    ["2026-12-27", "01:25", ["07:45 · 6h", "09:15 · 7h 30m, 15 min after 09:00"]],
  ])("offers both on %s at %s", (date, time, expected) => {
    expect(words(winter(time, date), date, "09:00", { fallAsleepMin: 20 })).toEqual(expected);
  });

  it("offers the wake-up time itself when no full cycle ends by it", () => {
    const { choices } = calc(winter("06:00", "2026-12-22"), "2026-12-22", "07:00");
    expect(choices.map(({ time, cycles, sleepMinutes }) => ({ time, cycles, sleepMinutes }))).toEqual([
      { time: "07:00", cycles: 0, sleepMinutes: 45 },
      { time: "07:45", cycles: 1, sleepMinutes: 90 },
    ]);
    // Never less than no sleep, when it's inside the time to fall asleep.
    expect(calc(winter("06:50", "2026-12-22"), "2026-12-22", "07:00").choices[0]).toMatchObject({ time: "07:00", cycles: 0, sleepMinutes: 0 });
  });

  it("ignores the seconds of now", () => {
    expect(calc(new Date("2026-12-21T23:15:59Z"), "2026-12-22", "07:00").choices[0].time).toBe("07:00");
  });

  it("says when to go to bed while more than seven cycles fit", () => {
    expect(calc(winter("12:00", "2026-12-28"), "2026-12-29", "09:00", { fallAsleepMin: 20 })).toEqual({
      choices: [],
      prompt: "Too early to set an alarm. Be in bed by 01:10 for 7h 30m before 09:00.",
    });
    // 20:15 + 15 = 20:30: seven cycles end at 07:00, eight don't.
    expect(calc(winter("20:15"), "2026-12-22", "07:00").choices[0]).toMatchObject({ time: "07:00", cycles: 7 });
    expect(calc(winter("18:45"), "2026-12-22", "07:00").choices).toEqual([]);
  });

  it("counts real time on the night the clocks go forward", () => {
    // Sat 27 Mar 2027 23:00 GMT. Sleep 23:15 GMT; 07:00 IST is 06:00 UTC, 6h45 away: 4 cycles.
    expect(words(new Date("2027-03-27T23:00:00Z"), "2027-03-28", "07:00")).toEqual(["06:15 · 6h", "07:45 · 7h 30m, 45 min after 07:00"]);
  });

  it("counts real time on the night the clocks go back", () => {
    // Sat 24 Oct 2026 23:00 IST = 22:00 UTC. Sleep 22:15 UTC; 07:00 GMT is 8h45 away: 5 cycles.
    expect(words(new Date("2026-10-24T22:00:00Z"), "2026-10-25", "07:00")).toEqual(["05:45 · 7h 30m", "07:15 · 9h, 15 min after 07:00"]);
  });

  it("works in summer time", () => {
    // 23:15 IST = 22:15 UTC.
    expect(calc(new Date("2026-07-01T22:15:00Z"), "2026-07-02", "07:00").choices[0]).toMatchObject({ time: "07:00", cycles: 5 });
  });
});

describe("bedtime without a wake-up time", () => {
  const night = (time: string, date: string, extra: Partial<BedtimeInput> = {}) => calc(winter(time, date), "2026-12-27", null, { fallAsleepMin: 20, ...extra });

  it("offers five and six cycles from falling asleep", () => {
    const { choices, prompt } = night("01:25", "2026-12-27");
    expect(choices.map((choice) => choice.words)).toEqual(["09:15 · 7h 30m", "10:45 · 9h"]);
    expect(prompt).toBe("Which alarm?");
  });

  it("names the first class and marks the alarm that comes after it", () => {
    const { choices, prompt } = night("01:25", "2026-12-27", { firstClass: "10:00" });
    expect(prompt).toBe("First class 10:00. Which alarm?");
    expect(choices.map(({ words, afterClass }) => ({ words, afterClass }))).toEqual([
      { words: "09:15 · 7h 30m", afterClass: false },
      { words: "10:45 · 9h, after your 10:00 class starts", afterClass: true },
    ]);
  });

  it("only answers between 19:00 and 07:00", () => {
    expect(night("19:00", "2026-12-26").choices).toHaveLength(2);
    expect(night("06:59", "2026-12-27").choices).toHaveLength(2);
    for (const time of ["07:00", "12:00", "18:59"]) expect(night(time, "2026-12-26").choices).toEqual([]);
    expect(night("12:00", "2026-12-26").prompt).toBe("Too early to set an alarm. There’s no wake-up time for that morning, so tap again when you go to bed.");
  });

  it("works back from a morning class while it's too early, not from one in the afternoon", () => {
    expect(night("12:00", "2026-12-26", { firstClass: "10:00" }).prompt).toBe("Too early to set an alarm. Be in bed by 02:10 for 7h 30m before your 10:00 class.");
    expect(night("12:00", "2026-12-26", { firstClass: "14:00" }).prompt).toContain("tap again when you go to bed");
  });

  it("counts real time over a clock change", () => {
    expect(words(new Date("2027-03-27T23:00:00Z"), "2027-03-28", null)).toEqual(["07:45 · 7h 30m", "09:15 · 9h"]);
  });
});

describe("nextWake", () => {
  const times: Record<string, string> = { "2026-12-21": "07:00", "2026-12-22": "08:30" };
  const lookup = (date: string) => times[date] ?? null;

  it("is tomorrow's time in the evening", () => {
    expect(nextWake(winter("23:00"), 4, lookup)).toEqual({ date: "2026-12-22", time: "08:30" });
  });

  it("is still the coming morning after midnight, before the day ends", () => {
    expect(nextWake(winter("01:30", "2026-12-22"), 4, lookup)).toEqual({ date: "2026-12-22", time: "08:30" });
  });

  it("is today's time when it's still to come", () => {
    expect(nextWake(winter("05:00"), 4, lookup)).toEqual({ date: "2026-12-21", time: "07:00" });
  });

  it("moves on once today's time has passed", () => {
    expect(nextWake(winter("07:00"), 4, lookup)).toEqual({ date: "2026-12-22", time: "08:30" });
  });

  it("works with a day that ends at midnight", () => {
    expect(nextWake(winter("01:30", "2026-12-22"), 0, lookup)).toEqual({ date: "2026-12-22", time: "08:30" });
  });

  it("is still this morning while it's night and it has no time", () => {
    expect(nextWake(winter("05:30", "2026-12-23"), 4, () => null)).toEqual({ date: "2026-12-23", time: null });
    expect(nextWake(winter("07:00", "2026-12-23"), 4, () => null)).toEqual({ date: "2026-12-24", time: null });
  });

  it("gives the date with no time when nothing is set", () => {
    expect(nextWake(winter("23:00", "2026-12-22"), 4, lookup)).toEqual({ date: "2026-12-23", time: null });
  });
});

describe("estimated sleep", () => {
  it("runs from falling asleep to the alarm, to five minutes", () => {
    expect(estimatedSleep(winter("01:25"), winter("09:15"), 20)).toBe(450);
    // Set a minute or two after it was worked out.
    expect(estimatedSleep(winter("01:27"), winter("09:15"), 20)).toBe(450);
    expect(estimatedSleep(winter("08:50"), winter("09:00"), 20)).toBe(0);
  });

  it("counts real time over a clock change", () => {
    // 23:00 GMT to 07:45 IST is 7h 45m.
    expect(estimatedSleep(new Date("2027-03-27T23:00:00Z"), new Date("2027-03-28T06:45:00Z"), 15)).toBe(450);
  });

  it("always says what is an estimate", () => {
    expect([estimateWords(0, 5), estimateWords(2, 5), estimateWords(5, 5)]).toEqual([null, "partly an estimate", "estimate"]);
  });
});

describe("formatSleep", () => {
  it.each([
    [450, "7h 30m"],
    [360, "6h"],
    [45, "45m"],
    [0, "0m"],
  ])("%i → %s", (minutes, text) => {
    expect(formatSleep(minutes)).toBe(text);
  });
});
