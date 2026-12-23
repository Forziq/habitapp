// Made-up exchange rates in the shape Frankfurter sends them.
export const FX_PATH = "/fx";

export const fakeFx = (date = "2026-12-22") => ({ amount: 1, base: "EUR", date, rates: { USD: 1.069, GBP: 0.836, JPY: 172.84, CHF: 0.925 } });
