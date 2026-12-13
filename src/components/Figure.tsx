"use client";

import { useState, type CSSProperties } from "react";

type Digit = { char: string; previous: string | null };

/**
 * A number in the figure face. It counts up on a page's first load and rolls, digit by
 * digit, when it changes. Screen readers always get the final value.
 */
export function Figure({ value, countUp = true }: { value: number; countUp?: boolean }) {
  const text = value.toLocaleString("en-GB");
  const [shown, setShown] = useState({ value, previousText: null as string | null });
  if (shown.value !== value) setShown({ value, previousText: shown.value.toLocaleString("en-GB") });

  const previousText = shown.value === value ? shown.previousText : null;
  const rising = previousText === null || value >= Number(previousText.replaceAll(",", ""));
  const digits: Digit[] = [...text].map((char, i) => {
    // Digits are compared from the right, so 9 → 10 rolls the units.
    const previous = previousText?.[previousText.length - text.length + i] ?? null;
    return { char, previous: previousText !== null && previous !== char ? (previous ?? " ") : null };
  });
  const countable = countUp && Number.isInteger(value) && value > 0 && value < 1000;

  return (
    <span className="figure" data-countable={countable ? "" : undefined}>
      <span className="sr-only">{text}</span>
      <span aria-hidden className="figure-digits">
        {digits.map(({ char, previous }, i) =>
          previous === null ? (
            <span key={i - text.length}>{char}</span>
          ) : (
            <span key={`${i - text.length}-${text}`} className="figure-digit" data-roll={rising ? "up" : "down"}>
              <span>
                <span className="block whitespace-pre">{rising ? previous : char}</span>
                <span className="block whitespace-pre">{rising ? char : previous}</span>
              </span>
            </span>
          ),
        )}
      </span>
      {countable && <span aria-hidden className="figure-count" style={{ "--figure": value, minWidth: `${text.length}ch` } as CSSProperties} />}
    </span>
  );
}

/** The unit or total next to a figure: smaller and quieter. */
export function FigureUnit({ children, className = "text-[0.58em]" }: { children: string; className?: string }) {
  return <span className={`leading-none text-ink-3 ${className}`}>{children}</span>;
}
