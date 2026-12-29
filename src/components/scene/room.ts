// What stands on a title's page, measured for the pieces that hang round it (lib/scene-pieces.ts).
import { isDesktop } from "@/lib/motion";
import type { Rect, Room } from "@/lib/scene-pieces";

const PRESSED = "a, button, input, select, textarea, label, [role=button], [role=slider]";
/** What the pieces hang round. On New backgrounds a page is shown small (SmallPage). */
export const POSTER = "[data-poster=big], [data-scene-small] [data-poster]";
const TITLE = "h1, [data-scene-title]";
export const isSmall = (page: HTMLElement) => "sceneSmall" in page.dataset;
/** The title may have small pieces on it, the poster has its own rules, and what's drawn here is no obstacle to itself. */
const SKIPPED = `${TITLE}, dialog, style, script, ${POSTER}, [data-backdrop], .page-leaving`;
const SCREENS = 1.5;

/** The page's top left corner, sidebar included: everything is measured from there. */
export type Origin = { x: number; y: number };

export function measure(page: HTMLElement, sky: HTMLElement): { room: Room; origin: Origin } {
  const lies = sky.getBoundingClientRect();
  const origin = { x: lies.left, y: lies.top };
  // A small one is laid out like a phone's page and shrunk, and the pieces hang on it as it was laid out.
  const small = isSmall(page);
  const scale = small && sky.offsetWidth > 0 ? lies.width / sky.offsetWidth : 1;
  const rect = ({ left, top, right, bottom }: DOMRect, from = origin): Rect => ({ l: (left - from.x) / scale, t: (top - from.y) / scale, r: (right - from.x) / scale, b: (bottom - from.y) / scale });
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

  const poster = page.querySelector<HTMLElement>(POSTER);
  const heading = page.querySelector(TITLE);
  const lines = heading ? words(heading) : [];
  const [width, height] = [lies.width / scale, lies.height / scale];
  const screens = small ? height : window.innerHeight * SCREENS;
  return {
    origin,
    room: {
      width,
      height: Math.min(height, screens),
      goesOn: height > screens + 1,
      wide: !small && isDesktop(),
      poster: poster && rect(poster.getBoundingClientRect()),
      title: lines.length > 0 ? { l: Math.min(...lines.map(({ l }) => l)), t: Math.min(...lines.map(({ t }) => t)), r: Math.max(...lines.map(({ r }) => r)), b: Math.max(...lines.map(({ b }) => b)) } : null,
      quiet: [...quiet, ...said],
      words: said,
    },
  };
}
