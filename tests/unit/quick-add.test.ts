import { describe, expect, it } from "vitest";
import { parseQuickAdd, type QuickAdd } from "@/lib/quick-add";

const LISTS = [
  { id: 1, name: "Inbox" },
  { id: 2, name: "College" },
  { id: 3, name: "Home jobs" },
  { id: 4, name: "Home" },
  { id: 5, name: "Café" },
];
/** Sunday 13 December 2026, 18:30 in Dublin. */
const EVENING = new Date("2026-12-13T18:30:00Z");

const parse = (text: string, options: { now?: Date; today?: string; defaultDate?: string | null } = {}) =>
  parseQuickAdd(text, { now: EVENING, today: "2026-12-13", lists: LISTS, ...options });

type Expected = Partial<Omit<QuickAdd, "title" | "understood">>;
const NOTHING: Required<Expected> = { dueDate: null, dueTime: null, priority: 0, listId: null, reminderOffsetMin: null, recurrence: null };

/** Checks every field, so a case also says what must not be understood. */
function check(text: string, title: string, expected: Expected, options?: Parameters<typeof parse>[1]) {
  const { understood, ...result } = parse(text, options);
  void understood;
  expect(result).toEqual({ ...NOTHING, ...expected, title });
}

const on = (dueDate: string, dueTime: string | null = null): Expected => ({ dueDate, dueTime });
const weekdays = (mask: number) => ({ type: "weekdays" as const, weekdays: mask });

describe("plain titles", () => {
  it.each([
    "Buy milk",
    "Read 20 pages",
    "Buy 2 pints",
    "Plan the March budget",
    "I may go to the gym",
    "Ring Jan about the lease",
    "Buy sun cream",
    "Watch 28 days later",
    "Good morning rolls for the office",
    "Send the weekly report",
    "Daily stand-up notes",
    "Fix bug #123",
    "Print today's notes",
    "Email last week's numbers",
    "Say hello!",
    "Set a reminder 15m before",
    "Ring home #nowhere",
  ])("%s", (text) => check(text, text, {}));

  it("tidies spaces", () => check("  Buy   milk ", "Buy milk", {}));
});

describe("dates", () => {
  it.each<[string, string, string]>([
    ["Pay rent today", "Pay rent", "2026-12-13"],
    ["Pay rent tomorrow", "Pay rent", "2026-12-14"],
    ["Tomorrow pay rent", "pay rent", "2026-12-14"],
    ["Finish essay by Friday", "Finish essay", "2026-12-18"],
    ["Essay due fri", "Essay", "2026-12-18"],
    ["Market on sat", "Market", "2026-12-19"],
    ["Ring the garage next week", "Ring the garage", "2026-12-14"],
    ["Post cards 18 Dec", "Post cards", "2026-12-18"],
    ["Post cards Dec 18th", "Post cards", "2026-12-18"],
    ["Post cards 15/12", "Post cards", "2026-12-15"],
    ["Book flights 5/1", "Book flights", "2027-01-05"],
    ["Book flights 1 December", "Book flights", "2027-12-01"],
    ["Renew passport 2027-02-03", "Renew passport", "2027-02-03"],
    ["Pay bill on the 20th", "Pay bill", "2026-12-20"],
    ["Pay bill on the 5th", "Pay bill", "2027-01-05"],
    ["Check oven in 3 days", "Check oven", "2026-12-16"],
    ["Check oven in a week", "Check oven", "2026-12-20"],
    ["Tidy shed this weekend", "Tidy shed", "2026-12-19"],
    // Said on a Sunday, "Sunday" is the next one.
    ["Roast sunday", "Roast", "2026-12-20"],
  ])("%s", (text, title, dueDate) => check(text, title, on(dueDate)));
});

describe("times", () => {
  it.each<[string, string, string, string]>([
    ["Call the bank tomorrow 6pm", "Call the bank", "2026-12-14", "18:00"],
    ["Call the bank 6pm tomorrow", "Call the bank", "2026-12-14", "18:00"],
    ["Fri 3pm dentist", "dentist", "2026-12-18", "15:00"],
    ["Friday call the bank at 3pm", "call the bank", "2026-12-18", "15:00"],
    ["Meet Sam wed 10:30", "Meet Sam", "2026-12-16", "10:30"],
    ["Meet Sam on friday at noon", "Meet Sam", "2026-12-18", "12:00"],
    ["Meet Sam tomorrow at 5", "Meet Sam", "2026-12-14", "17:00"],
    ["Meet Sam tomorrow at 9", "Meet Sam", "2026-12-14", "09:00"],
    ["Airport tomorrow 05:30", "Airport", "2026-12-14", "05:30"],
    ["Lecture mon 3-4pm", "Lecture", "2026-12-14", "15:00"],
    ["Run tomorrow morning", "Run", "2026-12-14", "09:00"],
    ["Film tonight", "Film", "2026-12-13", "20:00"],
    // No day given: the next time the clock says so.
    ["Call the bank 9pm", "Call the bank", "2026-12-13", "21:00"],
    ["Call the bank 5pm", "Call the bank", "2026-12-14", "17:00"],
    ["Take the bread out in 2 hours", "Take the bread out", "2026-12-13", "20:30"],
    ["Take the bread out in 30 mins", "Take the bread out", "2026-12-13", "19:00"],
  ])("%s", (text, title, dueDate, dueTime) => check(text, title, on(dueDate, dueTime)));
});

describe("after midnight, before the day ends", () => {
  // 01:30 on Monday the 14th is still Sunday the 13th in the app.
  const late = { now: new Date("2026-12-14T01:30:00Z") };
  it("days follow the app's day", () => {
    check("Pay rent today", "Pay rent", on("2026-12-13"), late);
    check("Pay rent tomorrow", "Pay rent", on("2026-12-14"), late);
  });
  it("times on their own and hours from now follow the clock", () => {
    check("Call the bank 9am", "Call the bank", on("2026-12-14", "09:00"), late);
    check("Take the bread out in 2 hours", "Take the bread out", on("2026-12-14", "03:30"), late);
  });
});

describe("summer time", () => {
  it("reads the clock in Dublin", () => {
    const summer = { now: new Date("2027-07-01T18:30:00Z"), today: "2027-07-01" };
    check("Swim in 1h", "Swim", on("2027-07-01", "20:30"), summer);
    check("Swim 7pm", "Swim", on("2027-07-02", "19:00"), summer);
  });
});

describe("priority, list and reminder", () => {
  it("reads !high, !med and !low in any case", () => {
    check("Pay rent !high", "Pay rent", { priority: 3 });
    check("Pay !MED rent", "Pay rent", { priority: 2 });
    check("Pay rent !medium", "Pay rent", { priority: 2 });
    check("!low Pay rent", "Pay rent", { priority: 1 });
  });

  it("finds lists by name, the longest first, with or without spaces and accents' case", () => {
    check("Essay #college", "Essay", { listId: 2 });
    check("Fix tap #home", "Fix tap", { listId: 4 });
    check("Fix tap #home jobs today", "Fix tap", { listId: 3, dueDate: "2026-12-13" });
    check("Fix tap #HomeJobs", "Fix tap", { listId: 3 });
    check("Fix tap #home-jobs", "Fix tap", { listId: 3 });
    check("Beans #CAFÉ", "Beans", { listId: 5 });
    check("Ring #homeless", "Ring #homeless", {});
  });

  it("reads reminders when there is a date", () => {
    check("Dentist fri 3pm remind 1h", "Dentist", { ...on("2026-12-18", "15:00"), reminderOffsetMin: 60 });
    check("Dentist fri remind 1d", "Dentist", { ...on("2026-12-18"), reminderOffsetMin: 1440 });
    check("Dentist remind me 15 minutes before fri 3pm", "Dentist", { ...on("2026-12-18", "15:00"), reminderOffsetMin: 15 });
    check("Dentist remind 15m", "Dentist", { ...on("2026-12-13"), reminderOffsetMin: 15 }, { defaultDate: "2026-12-13" });
  });

  it("takes any time before, up to 30 days", () => {
    check("Dentist fri remind 20m", "Dentist", { ...on("2026-12-18"), reminderOffsetMin: 20 });
    check("Dentist fri 3pm remind 3h", "Dentist", { ...on("2026-12-18", "15:00"), reminderOffsetMin: 180 });
    check("Dentist fri remind 30 days", "Dentist", { ...on("2026-12-18"), reminderOffsetMin: 43_200 });
  });

  it("leaves a reminder it can't set in the title", () => {
    check("Dentist remind 1h", "Dentist remind 1h", {});
    check("Dentist fri remind 31d", "Dentist remind 31d", on("2026-12-18"));
  });
});

describe("repeating", () => {
  it.each<[string, string, Expected]>([
    ["Water plants every day", "Water plants", { ...on("2026-12-13"), recurrence: { type: "daily" } }],
    ["Water plants daily", "Water plants", { ...on("2026-12-13"), recurrence: { type: "daily" } }],
    ["Vitamins every morning", "Vitamins", { ...on("2026-12-14", "09:00"), recurrence: { type: "daily" } }],
    ["Vitamins every day 8am", "Vitamins", { ...on("2026-12-14", "08:00"), recurrence: { type: "daily" } }],
    ["Gym every mon,wed", "Gym", { ...on("2026-12-14"), recurrence: weekdays(5) }],
    ["Gym every monday, wednesday and friday at 7pm", "Gym", { ...on("2026-12-14", "19:00"), recurrence: weekdays(21) }],
    ["Gym every tue & thu", "Gym", { ...on("2026-12-15"), recurrence: weekdays(10) }],
    ["Bus every weekday 7:30am", "Bus", { ...on("2026-12-14", "07:30"), recurrence: weekdays(31) }],
    ["Gym every mon from 4 Jan", "Gym", { ...on("2027-01-04"), recurrence: weekdays(1) }],
    ["Bins every 2 weeks on friday", "Bins", { ...on("2026-12-18"), recurrence: { type: "interval", days: 14 } }],
    ["Bins every two weeks", "Bins", { ...on("2026-12-13"), recurrence: { type: "interval", days: 14 } }],
    ["Change filter every 10 days", "Change filter", { ...on("2026-12-13"), recurrence: { type: "interval", days: 10 } }],
    ["Change filter every other day", "Change filter", { ...on("2026-12-13"), recurrence: { type: "interval", days: 2 } }],
    ["Ring gran weekly", "Ring gran", { ...on("2026-12-13"), recurrence: weekdays(64) }],
    ["Ring gran friday weekly", "Ring gran", { ...on("2026-12-18"), recurrence: weekdays(16) }],
    ["Rent monthly", "Rent", { ...on("2026-12-13"), recurrence: { type: "monthly", day: 13 } }],
    ["Rent monthly 1 Jan", "Rent", { ...on("2027-01-01"), recurrence: { type: "monthly", day: 1 } }],
    ["Rent monthly on the 31st", "Rent", { ...on("2026-12-31"), recurrence: { type: "monthly", day: 31 } }],
    ["Rent every month on the 1st", "Rent", { ...on("2027-01-01"), recurrence: { type: "monthly", day: 1 } }],
    ["Rent every 15th", "Rent", { ...on("2026-12-15"), recurrence: { type: "monthly", day: 15 } }],
  ])("%s", (text, title, expected) => check(text, title, expected));

  it("leaves rules it doesn't know in the title", () => {
    check("Service car every 6 months", "Service car every 6 months", {});
    check("Thank every one", "Thank every one", {});
  });
});

describe("everything together", () => {
  it("in any order", () => {
    const expected: Expected = { ...on("2026-12-18", "15:00"), priority: 3, listId: 2, reminderOffsetMin: 60 };
    check("Hand in essay fri 3pm #college !high remind 1h", "Hand in essay", expected);
    check("!high #college Hand in essay remind 1h fri 3pm", "Hand in essay", expected);
  });

  it("uses the default date until the text gives one", () => {
    const defaultDate = "2026-12-14";
    check("Pay rent", "Pay rent", on(defaultDate), { defaultDate });
    check("Pay rent 9am", "Pay rent", on(defaultDate, "09:00"), { defaultDate });
    check("Pay rent fri", "Pay rent", on("2026-12-18"), { defaultDate });
    check("Gym every wed", "Gym", { ...on("2026-12-16"), recurrence: weekdays(4) }, { defaultDate });
  });

  it("gives an empty title when nothing else is left", () => expect(parse("tomorrow 6pm !high").title).toBe(""));

  it("says which words gave the date, time and rule", () => {
    expect(parse("Order flour tomorrow 9am !high").understood).toBe("tomorrow 9am");
    expect(parse("Gym every mon,wed at 7pm").understood).toBe("every mon,wed at 7pm");
    expect(parse("Buy milk !high").understood).toBe("");
  });
});
