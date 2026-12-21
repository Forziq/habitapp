// Motion set in script follows the same rules as globals.css: the device's Reduce Motion
// beats the Motion setting, which the root layout puts on <html>.
export type MotionLevel = "full" | "calm" | "reduced";

export function motionLevel(): MotionLevel {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return "reduced";
  return document.documentElement.dataset.motion === "calm" ? "calm" : "full";
}

/** A duration token from globals.css in milliseconds, or one of lifeos.css read off an element inside the cockpit. */
export function duration(name: "fast" | "exit" | "base" | "step" | "sheet" | "page" | "glide" | "tint" | "streak", from: Element = document.documentElement): number {
  const value = getComputedStyle(from).getPropertyValue(`--${name}`).trim();
  return parseFloat(value) * (value.endsWith("ms") ? 1 : 1000); // the CSS build may shorten 150ms to .15s
}

export const EASE = {
  enter: "cubic-bezier(0.25, 1, 0.5, 1)",
  exit: "cubic-bezier(0.4, 0, 1, 1)",
  expressive: "cubic-bezier(0.16, 1, 0.3, 1)",
  soft: "cubic-bezier(0.33, 1, 0.68, 1)",
  calm: "cubic-bezier(0.22, 1, 0.36, 1)",
} as const;

/** The desktop layout: sidebar, dialogs and panels instead of tab bar and sheets. */
export function isDesktop(): boolean {
  return window.matchMedia("(min-width: 1024px)").matches;
}
