"use client";

import { useEffect, useState } from "react";
import { motionLevel } from "@/lib/motion";
import { partOfFigure } from "@/lib/wrapped";
import { cameByLink } from "./shell/arrival";

const COUNT_MS = 560;

/**
 * The page's one big figure, which counts up when he arrives by a link. It has its final width from the start, so
 * nothing beside it moves, and a screen reader is told the final figure at once.
 */
export function CountUp({ text }: { text: string }) {
  const [part, setPart] = useState(() => (cameByLink() && motionLevel() === "full" ? 0 : 1));
  const counting = part < 1;

  useEffect(() => {
    if (!counting) return;
    let began: number | null = null;
    let frame = requestAnimationFrame(function tick(now) {
      began ??= now;
      const gone = Math.min(1, (now - began) / COUNT_MS);
      setPart(gone === 1 ? 1 : 1 - (1 - gone) ** 4);
      if (gone < 1) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [counting]);

  if (!counting) return text;
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden data-counting className="relative inline-block">
        <span className="invisible">{text}</span>
        <span className="absolute left-0 top-0">{partOfFigure(text, part)}</span>
      </span>
    </>
  );
}
