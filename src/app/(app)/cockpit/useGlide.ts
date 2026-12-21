"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";
import { EASE, duration, motionLevel } from "@/lib/motion";

/** Rows ([data-glide] with an id) that changed place glide to the new one, tinted while they settle. The list has to be positioned. */
export function useGlide(list: RefObject<HTMLElement | null>): void {
  const places = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const next = new Map<string, number>();
    const still = motionLevel() === "reduced";
    for (const row of list.current?.querySelectorAll<HTMLElement>("[data-glide]") ?? []) {
      const id = row.dataset.glide!;
      const top = row.offsetTop;
      const from = places.current.get(id);
      next.set(id, top);
      if (still || from === undefined || from === top) continue;
      row.animate([{ transform: `translateY(${from - top}px)` }, { transform: "none" }], { duration: duration("glide", row), easing: EASE.calm });
      row.animate([{ backgroundColor: getComputedStyle(row).getPropertyValue("--accent-soft") }, {}], { duration: duration("tint", row), easing: EASE.soft });
    }
    places.current = next;
  });
}
