import { describe, expect, it } from "vitest";
import { bedtime, formatSleep, nextWake, type BedtimeInput } from "@/lib/sleep";

// Winter: Dublin is on UTC. Summer: UTC+1.
const winter = (time: string, date = "2026-12-21") => new Date(`${date}T${time}:00Z`);

function calc(now: Date, wakeDate: string, wakeTime: string, extra: Partial<BedtimeInput> = {}) {
  return bedtime({ now, wakeDate, wakeTime, fallAsleepMin: 15, allowanceMin: 10, ...extra });
}

describe("bedtime", () => {
  it("lands exactly on the target when whole cycles fit", () => {
    const result = calc(winter("23:15"), "2026-12-22", "07:00");
    expect(result).toMatchObject({ alarmTime: "07:00", alarmDate: "2026-12-22", cycles: 5, sleepMinutes: 450, fits: true });
    expect(result.sentence).toBe("Alarm 07:00 · 5 cycles · 7h 30m");
  });

  it("goes past the target within the allowance", () => {
    expect(calc(winter("23:19"), "2026-12-22", "07:00")).toMatchObject({ alarmTime: "07:04", cycles: 5 });
  });

  it("counts the allowance's last minute as fitting", () => {
    expect(calc(winter("23:25"), "2026-12-22", "07:00")).toMatchObject({ alarmTime: "07:10", cycles: 5 });
  });

  it("drops a cycle once it would go past the allowance", () => {
    const result = calc(winter("23:26"), "2026-12-22", "07:00");
    expect(result).toMatchObject({ alarmTime: "05:41", cycles: 4, sleepMinutes: 360 });
    expect(result.sentence).toBe("Alarm 05:41 · 4 cycles · 6h");
  });

  it("prefers the latest time that fits, even before the target", () => {
    // 22:00 + 15 = 22:15. 6 cycles = 07:15 is past 07:10, so 5 cycles: 05:45.
    expect(calc(winter("22:00"), "2026-12-22", "07:00")).toMatchObject({ alarmTime: "05:45", cycles: 5 });
  });

  it("works past midnight", () => {
    // 01:30 + 15 = 01:45. 3 cycles = 06:15; 4 = 07:45 is too late.
    expect(calc(winter("01:30", "2026-12-22"), "2026-12-22", "07:00")).toMatchObject({ alarmTime: "06:15", alarmDate: "2026-12-22", cycles: 3 });
  });

  it("ignores the seconds of now", () => {
    expect(calc(new Date("2026-12-21T23:15:59Z"), "2026-12-22", "07:00").alarmTime).toBe("07:00");
  });

  it("says 1 cycle", () => {
    expect(calc(winter("04:00", "2026-12-22"), "2026-12-22", "07:00").sentence).toBe("Alarm 05:45 · 1 cycle · 1h 30m");
  });

  it("returns the target with a note when not even one cycle fits", () => {
    const result = calc(winter("06:00", "2026-12-22"), "2026-12-22", "07:00");
    expect(result).toMatchObject({ alarmTime: "07:00", cycles: 0, sleepMinutes: 45, fits: false });
    expect(result.note).toMatch(/not enough time/i);
    expect(result.sentence).toBe("Alarm 07:00 · under one cycle · 45m");
  });

  it("never gives negative sleep when the target is inside the fall-asleep time", () => {
    expect(calc(winter("06:50", "2026-12-22"), "2026-12-22", "07:00")).toMatchObject({ alarmTime: "07:00", cycles: 0, sleepMinutes: 0 });
  });

  it("uses the settings", () => {
    // 23:00 + 30 = 23:30. 5 cycles = 07:00, within 0 allowance.
    expect(calc(winter("23:00"), "2026-12-22", "07:00", { fallAsleepMin: 30, allowanceMin: 0 })).toMatchObject({ alarmTime: "07:00", cycles: 5 });
    // 23:01 + 30 = 23:31. 5 cycles = 07:01, one minute over a 0 allowance.
    expect(calc(winter("23:01"), "2026-12-22", "07:00", { fallAsleepMin: 30, allowanceMin: 0 })).toMatchObject({ alarmTime: "05:31", cycles: 4 });
  });

  it("counts real time on the night the clocks go forward", () => {
    // Sat 27 Mar 2027 23:00 GMT. Sleep 23:15 GMT; 07:00 IST is 06:00 UTC, 6h45 away (+10 = 6h55): 4 cycles.
    const result = calc(new Date("2027-03-27T23:00:00Z"), "2027-03-28", "07:00");
    expect(result).toMatchObject({ cycles: 4, sleepMinutes: 360, alarmTime: "06:15", alarmDate: "2027-03-28" });
  });

  it("counts real time on the night the clocks go back", () => {
    // Sat 24 Oct 2026 23:00 IST = 22:00 UTC. Sleep 22:15 UTC; 07:00 GMT is 8h45 away (+10 = 8h55): 5 cycles.
    const result = calc(new Date("2026-10-24T22:00:00Z"), "2026-10-25", "07:00");
    expect(result).toMatchObject({ cycles: 5, alarmTime: "05:45", alarmDate: "2026-10-25" });
  });

  it("works in summer time", () => {
    // 23:15 IST = 22:15 UTC.
    expect(calc(new Date("2026-07-01T22:15:00Z"), "2026-07-02", "07:00")).toMatchObject({ alarmTime: "07:00", cycles: 5 });
  });

  it("gives the alarm as an instant", () => {
    expect(calc(winter("23:15"), "2026-12-22", "07:00").alarmAt.toISOString()).toBe("2026-12-22T07:00:00.000Z");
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

  it("gives the date with no time when nothing is set", () => {
    expect(nextWake(winter("23:00", "2026-12-22"), 4, lookup)).toEqual({ date: "2026-12-23", time: null });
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
