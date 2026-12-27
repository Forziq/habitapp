import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as feedRoute } from "@/app/cal/[file]/route";
import { getDb } from "@/db/client";
import { settings, users } from "@/db/schema";
import { createCountdown, deleteCountdown, updateCountdown } from "@/server/services/countdowns";
import { marksBetween } from "@/server/services/day-marks";
import { addPerson, deletePerson, updatePerson } from "@/server/services/people";
import { updateSettings } from "@/server/services/settings";
import { freshDb } from "./helpers";

let userId: number;
beforeEach(() => {
  process.env.APP_URL = "https://habit.example";
  vi.useFakeTimers({ now: new Date("2027-01-10T12:00:00Z"), toFake: ["Date"] });
  freshDb();
  userId = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get().id;
  getDb().insert(settings).values({ userId, calendarToken: "feed-token" }).run();
  return () => void vi.useRealTimers();
});

const feed = async () => (await feedRoute(new Request("http://localhost/cal/feed-token.ics"), { params: Promise.resolve({ file: "feed-token.ics" }) })).text();
/** "uid date" of every event whose uid starts with a word. */
async function days(kind: "birthday" | "countdown") {
  return (await feed())
    .split("BEGIN:VEVENT")
    .slice(1)
    .flatMap((event) => {
      const [, uid] = /UID:(\S+)@/.exec(event)!;
      return uid.startsWith(kind) ? [`${uid} ${/DTSTART;\S+?:(\d{8}(?:T\d{4})?)/.exec(event)![1]}`] : [];
    })
    .sort();
}

describe("the calendar link", () => {
  it("has each birthday from the last four weeks and the next two", async () => {
    const late = addPerson({ name: "Aoife", birthday: "2006-12-20" }).id;
    addPerson({ name: "Sam", birthday: "06-01" });
    addPerson({ name: "Leap", birthday: "2004-02-29" });
    addPerson({ name: "Today", birthday: "01-10" });
    addPerson({ name: "Unknown" });
    expect(await days("birthday")).toEqual([
      "birthday-1-2026 20261220", "birthday-1-2027 20271220", "birthday-1-2028 20281220",
      "birthday-2-2027 20270601", "birthday-2-2028 20280601",
      "birthday-3-2027 20270228", "birthday-3-2028 20280229",
      "birthday-4-2027 20270110", "birthday-4-2028 20280110",
    ]);
    const ics = await feed();
    expect(ics).toContain("SUMMARY:Aoife’s birthday");
    expect(ics).toContain("DESCRIPTION:Turns 21");
    expect(ics).toContain("URL:https://habit.example/brain/people/1");
    expect(ics.match(/Turns/g)).toHaveLength(5);
    // Corrected, it's the same event on another day.
    updatePerson(late, { birthday: "2006-12-22" });
    expect((await days("birthday"))[0]).toBe("birthday-1-2026 20261222");
    deletePerson(late);
    expect((await days("birthday")).some((one) => one.startsWith("birthday-1"))).toBe(false);
  });

  it("has countdowns on their day or at their time, a yearly one twice, and keeps one that is over", async () => {
    const flight = createCountdown({ name: "Flight", date: "2027-01-12", time: "06:15" }).id;
    createCountdown({ name: "Holiday", date: "2020-08-01", yearly: true });
    vi.setSystemTime(new Date("2027-01-20T12:00:00Z"));
    expect(await days("countdown")).toEqual([`countdown-${flight} 20270112T0615`, "countdown-2-2027 20270801", "countdown-2-2028 20280801"]);
    updateCountdown(flight, { date: "2027-02-01" });
    expect((await days("countdown"))[0]).toBe("countdown-1 20270201T0615");
    deleteCountdown(flight);
    expect(await days("countdown")).toHaveLength(2);
  });

  it("leaves either out when its switch is off, which Upcoming doesn't mind", async () => {
    addPerson({ name: "Aoife", birthday: "01-15" });
    createCountdown({ name: "Exam", date: "2027-01-14" });
    updateSettings(userId, { calendarBirthdays: false });
    expect([(await days("birthday")).length, (await days("countdown")).length]).toEqual([0, 1]);
    updateSettings(userId, { calendarBirthdays: true, calendarCountdowns: false });
    expect([(await days("birthday")).length, (await days("countdown")).length]).toEqual([2, 0]);
    expect(marksBetween("2027-01-11", "2027-02-09", "2027-01-10")).toMatchObject([{ kind: "countdown", title: "Exam", date: "2027-01-14", href: "/grow/countdowns" }, { kind: "birthday", title: "Aoife’s birthday", date: "2027-01-15", href: "/brain/people/1" }]);
  });
});
