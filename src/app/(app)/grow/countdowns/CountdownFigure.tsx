"use client";

import { useSeconds } from "@/components/useSeconds";
import { countdownWords, timeLeft } from "@/lib/countdowns";
import type { CountdownView } from "@/server/services/countdowns";

const two = (value: number) => String(value).padStart(2, "0");

/**
 * What is left, the way this one is set to say it. A live one changes every second, which only the eye is told:
 * a screen reader hears the days left. Only words of two parts can wrap, so only they give way to the name.
 */
export function CountdownFigure({ countdown, today, now, className = "" }: { countdown: CountdownView; today: string; /** From the server at first, then each minute. */ now: number; className?: string }) {
  const live = countdown.format === "live" && countdown.state === "coming";
  const current = useSeconds(now, live);
  const clock = { now: live ? current : now, today };
  const one = { ...countdown, date: countdown.next, yearly: false };
  const words = countdownWords(one, clock);
  if (!live || words === "Today") return <span className={`${words.includes(", ") ? "max-w-1/2 text-right" : "whitespace-nowrap"} ${words === "Today" ? "" : "mono"} font-medium ${className}`}>{words.includes(", ") ? words.split(", ").map((part, i, all) => <span key={part} className="inline-block">{part}{i < all.length - 1 && <>,&nbsp;</>}</span>) : words}</span>;
  const { days, hours, minutes, seconds } = timeLeft(one, clock);
  return (
    <span className={`whitespace-nowrap font-medium ${className}`}>
      <span className="sr-only">{words}</span>
      <span aria-hidden className="mono">{days > 0 && <>{days}<span className="font-normal text-ink-2">d </span></>}{two(hours)}:{two(minutes)}:{two(seconds)}</span>
    </span>
  );
}
