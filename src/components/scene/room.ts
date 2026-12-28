// What stands on a title's page, measured for the pieces that hang round it (lib/scene-pieces.ts).
import { isDesktop } from "@/lib/motion";
import type { Rect, Room } from "@/lib/scene-pieces";

const PRESSED = "a, button, input, select, textarea, label, [role=button], [role=slider]";
/** The title may have small pieces on it, the poster has its own rules, and what's drawn here is no obstacle to itself. */
const SKIPPED = "h1, dialog, style, script, [data-poster=big], [data-backdrop], .page-leaving";
const SCREENS = 1.5;

/** The page's top left corner, sidebar included: everything is measured from there. */
export type Origin = { x: number; y: number };

export function measure(page: HTMLElement, sky: HTMLElement): { room: Room; origin: Origin } {
  const lies = sky.getBoundingClientRect();
  const origin = { x: lies.left, y: lies.top };
  const rect = ({ left, top, right, bottom }: DOMRect, from = origin): Rect => ({ l: left - from.x, t: top - from.y, r: right - from.x, b: bottom - from.y });
  const words = (node: Node, from = origin): Rect[] => {
    const range = document.createRange();
    range.selectNodeContents(node);
    // What only a screen reader sees is a pixel large.
    return [...range.getClientRects()].filter(({ width, height }) => width > 2 && height > 2).map((one) => rect(one, from));
  };

  const [quiet, said]: [Rect[], Rect[]] = [[], []];
  const visit = (node: Node, from: Origin) => {
    if (node.nodeType === Node.TEXT_NODE) return void (node.textContent!.trim() && said.push(...words(node, from)));
    if (!(node instanceof Element) || node.matches(SKIPPED)) return;
    const style = getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden") return;
    // The phone's bar stays where it is while the page scrolls. It counts where it stands over the top of the page.
    const fixed = style.position === "fixed";
    if (fixed && node.ariaHidden === "true") return;
    const base = fixed ? { x: 0, y: 0 } : from;
    if (node.matches(PRESSED)) {
      const box = node.getBoundingClientRect();
      if (box.width > 2 && box.height > 2) quiet.push(rect(box, base));
      // Its own words have its panel under them, but a link stands straight on the page.
      if (node.matches("a:not(.row)")) said.push(...words(node, base));
      return;
    }
    node.childNodes.forEach((child) => visit(child, base));
  };
  visit(page, origin);

  const poster = page.querySelector<HTMLElement>("[data-poster=big]");
  const heading = page.querySelector("h1");
  const lines = heading ? words(heading) : [];
  const screens = window.innerHeight * SCREENS;
  return {
    origin,
    room: {
      width: lies.width,
      height: Math.min(lies.height, screens),
      goesOn: lies.height > screens + 1,
      wide: isDesktop(),
      poster: poster && rect(poster.getBoundingClientRect()),
      title: lines.length > 0 ? { l: Math.min(...lines.map(({ l }) => l)), t: Math.min(...lines.map(({ t }) => t)), r: Math.max(...lines.map(({ r }) => r)), b: Math.max(...lines.map(({ b }) => b)) } : null,
      quiet: [...quiet, ...said],
      words: said,
    },
  };
}
