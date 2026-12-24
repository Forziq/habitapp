import type { CSSProperties } from "react";
import { changedDigits } from "@/lib/habits";

/** A streak's figure. Given the streak before a tick, the digits that changed roll up to the new ones, the last one first. */
export function StreakCount({ value, from }: { value: number; from?: number }) {
  if (from === undefined || from >= value) return value;
  const digits = changedDigits(from, value);
  return digits.map(({ digit, before }, index) => {
    const place = digits.length - 1 - index;
    return before === null ? digit : (
      <span key={place} style={{ "--i": place } as CSSProperties} className="count-up">
        <span data-from={before}>{digit}</span>
      </span>
    );
  });
}
