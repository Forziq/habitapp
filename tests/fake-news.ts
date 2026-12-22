// Made-up news in the shape of the weekly export, around a given day. The real one is copyrighted and never goes in the repo.
import { addDays, dublinInstant, dublinParts } from "../src/lib/day";

export const NEWS_PATH = "/ff_calendar_thisweek.json";

export function fakeNews(now = new Date()) {
  const today = dublinParts(now).date;
  const event = (days: number, time: string, country: string, impact: string, title: string, forecast = "", previous = "") => ({ title, country, date: dublinInstant(addDays(today, days), time).toISOString(), impact, forecast, previous });
  return [
    event(-1, "09:30", "GBP", "Medium", "Services PMI", "51.2", "50.9"),
    event(0, "00:30", "JPY", "Medium", "Tokyo Core CPI y/y", "2.1%", "2.0%"),
    event(0, "00:30", "JPY", "Low", "Unemployment Rate", "2.5%", "2.5%"),
    event(0, "13:30", "CAD", "High", "GDP m/m", "0.1%", "0.2%"),
    event(0, "13:30", "USD", "High", "Core PCE Price Index m/m", "0.2%", "0.3%"),
    event(0, "15:00", "USD", "Low", "New Home Sales", "640K", "655K"),
    event(0, "23:55", "GBP", "High", "BOE Gov Example Speaks at a Dinner With a Very Long Name in the City of London"),
    event(1, "00:01", "GBP", "Holiday", "Bank Holiday"),
    event(1, "02:02", "JPY", "Medium", "BOJ Summary of Opinions"),
    event(1, "13:30", "USD", "Medium", "Unemployment Claims", "210K", "215K"),
  ];
}
