// Lets Claude add a picture to the trading journal. A tool call can't carry a file, so it gets a signed link
// to send the file to, the same as the app's own upload.
import { z } from "zod";
import { SIDE_LABELS, tradeName } from "@/lib/trading";
import { env } from "@/server/env";
import { LINK_SECONDS, uploadUrl, type UploadTarget } from "@/server/media-links";
import { invalid } from "./errors";
import { getPlan } from "./trade-plans";
import { getTrade } from "./trading";
import { daySide, requirePastDay, tradingDay } from "./trading-shared";
import { calendarDate } from "./validation";

export const SCREENSHOT_PLACES = ["trade", "plan", "session", "wrap_up"] as const;

export const screenshotLinkInput = z.strictObject({
  to: z.enum(SCREENSHOT_PLACES).describe("trade or plan (give id), session (a day's charts from before trading) or wrap_up (the end of a day)."),
  id: z.number().int().positive().optional().describe("The trade's or the plan's."),
  date: calendarDate.optional().describe("session and wrap_up: the trading day. Default: today."),
  side: daySide.describe("session and wrap_up: which half of the journal, futures_forex or solana. Default: futures_forex."),
  after: z.boolean().default(false).describe("plan: taken later, to show what price did afterwards."),
});

/** The link, and in words what it adds to. */
export function screenshotLink({ to, id, date, side, after }: z.output<typeof screenshotLinkInput>): { url: string; minutes: number; addsTo: string } {
  const [target, addsTo] = ((): [UploadTarget, string] => {
    if (to === "session" || to === "wrap_up") {
      if (id !== undefined) throw invalid(`A ${to === "session" ? "session" : "wrap-up"} goes by date, not id.`);
      const day = requirePastDay(date ?? tradingDay(new Date()));
      return [{ kind: to, date: day, side }, `the ${side === "solana" ? `${SIDE_LABELS.solana} ` : ""}${to === "session" ? "session" : "wrap-up"} of ${day}`];
    }
    if (id === undefined) throw invalid(`Give the ${to}'s id.`);
    if (to === "trade") return [{ kind: "trade", tradeId: id }, `${tradeName(getTrade(id), "trade")} (${id})`];
    return [{ kind: "plan", planId: id, after }, `the plan ${tradeName(getPlan(id), "trade")} (${id})`];
  })();
  return { url: new URL(uploadUrl(target), env.appUrl).href, minutes: LINK_SECONDS / 60, addsTo };
}
