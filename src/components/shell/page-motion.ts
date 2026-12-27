// How one page makes way for the next: Depth or Glide (Settings → Appearance). It moves the panels themselves with the
// Web Animations API, not a picture of the page: the browser's own page transitions freeze the field behind the glass,
// make blurred panels slow and swallow presses while they run. Here a press works from the first moment.
import { duration, EASE, isDesktop, motionLevel, type PageMotion } from "@/lib/motion";
import { cameByLink, pageIsUp } from "./arrival";
import { isAlone, placeOrder } from "./places";

/** What stands on its own on a page. Boxes that only hold others are gone through. */
const PART = ".glass, .row, header, h1, h2, h3, p, button, a, img, svg, form, ul, ol, input, select, textarea, [role=img]";
const STAGGERED = 7;
const STAGGER_MS = 12;
const LEAVE_MS = { depth: 180, glide: 120 } as const;

/** The parts of a page that can be seen now, from top to bottom. */
function partsOf(root: Element): HTMLElement[] {
  const found: HTMLElement[] = [];
  const visit = (element: Element) => {
    if (element.tagName === "DIALOG") return;
    if (!element.matches(PART)) return [...element.children].forEach(visit);
    const { top, bottom, width } = element.getBoundingClientRect();
    if (width > 0 && bottom > 0 && top < window.innerHeight) found.push(element as HTMLElement);
  };
  [...root.children].forEach(visit);
  return found;
}

/** Rows that grow into the page they open. */
const GROWS = /^\/(?:grow\/goals|brain\/(?:ideas|lessons|memories|people|media|books)|track\/trading|habits)\/\d+$/;
type Pressed = { path: string; at: number; box: DOMRect; words: { text: string; box: DOMRect; size: number }[] };
let pressed: Pressed | null = null;
const PRESS_LASTS_MS = 5000;

/** Remembers the row that was pressed, before its page comes. */
export function rememberRow(event: MouseEvent): void {
  // Whatever comes of a press isn't a way back.
  pageIsUp();
  const link = (event.target as Element).closest?.("a[href]");
  pressed = null;
  if (!(link instanceof HTMLAnchorElement) || !GROWS.test(link.pathname)) return;
  const row = link.closest("li, .row") ?? link;
  pressed = {
    path: link.pathname,
    at: Date.now(),
    box: row.getBoundingClientRect(),
    words: [...row.querySelectorAll("span, h3, b")].map((one) => ({ text: one.textContent!.trim(), box: one.getBoundingClientRect(), size: parseFloat(getComputedStyle(one).fontSize) })),
  };
}

export type Leaving = { parts: Set<Element>; copy: HTMLElement | null };

/** Before the old page goes: what is on it, and a copy that can still be seen on its way out. */
export function beforeLeaving(root: HTMLElement): Leaving | null {
  const level = motionLevel();
  if (level === "reduced" || !cameByLink()) return null;
  return { parts: new Set(partsOf(root)), copy: level === "full" ? copyOf(root) : null };
}

/** The page as a picture of itself: nothing in it can be pressed, found by name, or taken for a part of the next page. */
function copyOf(root: HTMLElement): HTMLElement {
  const { left, top, width } = root.getBoundingClientRect();
  const side = getComputedStyle(root);
  const copy = document.createElement("div");
  copy.append(...[...root.children].map((child) => child.cloneNode(true)));
  copy.querySelectorAll("dialog").forEach((dialog) => dialog.remove());
  // A second radio button with the same name would switch off the one on the new page.
  copy.querySelectorAll("[name]").forEach((field) => field.removeAttribute("name"));
  copy.querySelectorAll("[id]:not(linearGradient, radialGradient, clipPath, mask, pattern)").forEach((one) => one.removeAttribute("id"));
  // The field and the tab bar look for these.
  copy.querySelectorAll("[data-side], [data-dock]").forEach((one) => ["data-side", "data-dock"].forEach((name) => one.removeAttribute(name)));
  copy.inert = true;
  copy.ariaHidden = "true";
  copy.className = `page-leaving ${root.className}`;
  Object.assign(copy.style, { position: "fixed", left: `${left}px`, top: `${top}px`, width: `${width}px`, margin: "0", pointerEvents: "none" });
  for (const name of ["--side", "--side-2"]) copy.style.setProperty(name, side.getPropertyValue(name));
  return copy;
}

/** 1: on to something further down the sidebar or deeper in, −1: back up. */
export function directionOf(from: string, to: string): 1 | -1 {
  const [a, b] = [placeOrder(from), placeOrder(to)];
  if (a !== b) return b > a ? 1 : -1;
  return to.length >= from.length ? 1 : -1;
}

/** The new page is in place: moves it in, and the old one out behind it. */
export function playPage(root: HTMLElement, { parts: before, copy }: Leaving, from: string, to: string): void {
  if (isAlone(to)) return;
  // What was there already, such as the list beside a note, stays still.
  const parts = partsOf(root).filter((part) => !before.has(part));
  if (parts.length === 0) return;
  if (!copy) {
    parts.forEach((part) => part.animate([{ opacity: 0 }, { opacity: 1 }], { duration: duration("fast"), easing: EASE.enter }));
    return;
  }
  const motion = (document.documentElement.dataset.pageMotion ?? "glide") as PageMotion;
  const whole = duration("page");
  const persisted = [...before].some((part) => part.isConnected);
  // Beside something that stays, a copy of everything would double it.
  if (!persisted) {
    root.before(copy);
    leave(copy, motion, directionOf(from, to));
  }

  const grown = growRow(root, to, whole);
  const moving = parts.filter((part) => !grown.has(part));
  if (motion === "depth") {
    if (!persisted) {
      root.style.transformOrigin = `50% ${window.innerHeight * 0.4 - root.getBoundingClientRect().top}px`;
      root.animate([{ transform: "scale(1.035)" }, { transform: "none" }], { duration: whole, easing: EASE.calm });
    }
    moving.forEach((part) => part.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: 40, easing: EASE.enter, fill: "backwards" }));
    return;
  }
  const way = directionOf(from, to);
  const ordered = way === 1 ? moving : moving.toReversed();
  const axis = isDesktop() ? "Y" : "X";
  ordered.forEach((part, index) => {
    const late = Math.min(index, STAGGERED);
    part.animate([{ opacity: 0, transform: `translate${axis}(${(44 + late * 8) * way}px)` }, { opacity: 1, transform: "none" }], { duration: whole - STAGGERED * STAGGER_MS, delay: late * STAGGER_MS, easing: EASE.calm, fill: "backwards" });
  });
}

function leave(copy: HTMLElement, motion: PageMotion, way: 1 | -1): void {
  const options = { duration: LEAVE_MS[motion], easing: EASE.exit, fill: "forwards" } as const;
  const axis = isDesktop() ? "Y" : "X";
  // Each part fades by itself: glass inside something that fades loses its blur.
  partsOf(copy).forEach((part) => part.animate([{ opacity: 1 }, { opacity: 0 }], options));
  copy.style.transformOrigin = `50% ${window.innerHeight * 0.4 - copy.getBoundingClientRect().top}px`;
  const away = copy.animate([{ transform: "none" }, { transform: motion === "depth" ? "scale(0.955)" : `translate${axis}(${-36 * way}px)` }], options);
  const gone = () => copy.remove();
  away.finished.then(gone, gone);
}

/** The pressed row grows into the page's big panel, and its words into the title. Returns the parts it has moved itself. */
function growRow(root: HTMLElement, to: string, whole: number): Set<Element> {
  const row = pressed;
  pressed = null;
  const moved = new Set<Element>();
  if (!row || row.path !== to || Date.now() - row.at > PRESS_LASTS_MS) return moved;
  const hero = root.querySelector<HTMLElement>(".rounded-hero");
  if (!hero) return moved;
  const box = hero.getBoundingClientRect();
  if (box.top > window.innerHeight || box.width === 0) return moved;
  const options = { duration: whole, easing: EASE.calm };

  // The panel's glass is a layer of its own while it grows, so what stands in it isn't stretched.
  const glass = document.createElement("div");
  glass.className = "glass glass-strong rounded-hero";
  glass.ariaHidden = "true";
  Object.assign(glass.style, { position: "fixed", left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`, transformOrigin: "0 0", pointerEvents: "none" });
  root.before(glass);
  hero.classList.add("glass-lent");
  moved.add(hero);
  for (const child of hero.children) child.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: 110, easing: EASE.enter, fill: "backwards" });
  const grow = glass.animate([{ transform: `translate(${row.box.left - box.left}px, ${row.box.top - box.top}px) scale(${row.box.width / box.width}, ${row.box.height / box.height})` }, { transform: "none" }], options);
  const done = () => {
    glass.remove();
    hero.classList.remove("glass-lent");
  };
  grow.finished.then(done, done);

  const title = root.querySelector<HTMLElement>("h1");
  const words = title && row.words.find(({ text }) => text === title.textContent!.trim());
  if (title && words) {
    const end = title.getBoundingClientRect();
    const scale = words.size / parseFloat(getComputedStyle(title).fontSize);
    title.style.transformOrigin = "0 50%";
    title.animate([{ transform: `translate(${words.box.left - end.left}px, ${words.box.top + words.box.height / 2 - end.top - end.height / 2}px) scale(${scale})` }, { transform: "none" }], options);
    // Its header would carry it along a second time.
    const header = title.closest("header");
    if (header) moved.add(header);
    moved.add(title);
  }
  return moved;
}
