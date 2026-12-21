"use client";

import { useEffect, type RefObject } from "react";

const PRESS = "lifeos-press";

/** The field answers: threads warm, node glows swell and the timeline's now-node pulses once. */
export function pressField(): void {
  document.dispatchEvent(new Event(PRESS));
}

/** Restarts the element's one-off animation: its two names are the same keyframes. */
export function playPress(element: Element | null): void {
  if (!(element instanceof HTMLElement || element instanceof SVGElement)) return;
  element.dataset.press = element.dataset.press === "a" ? "b" : "a";
}

/** Plays the element's animation on every press. */
export function useOnPress(ref: RefObject<Element | null>): void {
  useEffect(() => {
    const play = () => playPress(ref.current);
    document.addEventListener(PRESS, play);
    return () => document.removeEventListener(PRESS, play);
  }, [ref]);
}
