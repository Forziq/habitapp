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
    // What lies behind the page moves by its own rules (openScent, leaveScent).
    if (element.tagName === "DIALOG" || element.matches("[data-backdrop], style")) return;
    if (!element.matches(PART)) return [...element.children].forEach(visit);
    const { top, bottom, width } = element.getBoundingClientRect();
    if (width > 0 && bottom > 0 && top < window.innerHeight) found.push(element as HTMLElement);
  };
  [...root.children].forEach(visit);
  return found;
}

/** Rows that grow into the page they open. */
const GROWS = /^\/(?:grow\/goals|brain\/(?:ideas|lessons|memories|people|media|books)|track\/trading|habits)\/\d+$/;
/** A perfume opens in its own way: its bottle glides from where it stood and its colours spread from there. */
const PERFUME = /^\/brain\/perfumes\/\d+$/;
const BOTTLE_MS = 620;
const SPREAD_MS = 900;
const FADE_MS = 350;
type Pressed = { path: string; at: number; bottle: DOMRect | null; box: DOMRect; words: { text: string; box: DOMRect; size: number }[] };
let pressed: Pressed | null = null;
const PRESS_LASTS_MS = 5000;

/** Remembers the row that was pressed, before its page comes. */
export function rememberRow(event: MouseEvent): void {
  // Whatever comes of a press isn't a way back.
  pageIsUp();
  const link = (event.target as Element).closest?.("a[href]");
  pressed = null;
  if (!(link instanceof HTMLAnchorElement) || !(GROWS.test(link.pathname) || PERFUME.test(link.pathname))) return;
  const row = link.closest("li, .row") ?? link;
  pressed = {
    path: link.pathname,
    at: Date.now(),
    box: row.getBoundingClientRect(),
    bottle: link.querySelector(".bottle")?.getBoundingClientRect() ?? null,
    words: [...row.querySelectorAll("span, h3, b")].map((one) => ({ text: one.textContent!.trim(), box: one.getBoundingClientRect(), size: parseFloat(getComputedStyle(one).fontSize) })),
  };
}

export type Leaving = { parts: Set<Element>; copy: HTMLElement | null; scent: HTMLElement | null };

/** Before the old page goes: what is on it, and a copy that can still be seen on its way out. */
export function beforeLeaving(root: HTMLElement, to: string): Leaving | null {
  const level = motionLevel();
  if (!cameByLink()) return null;
  const scent = copyScent(root);
  // Without motion nothing moves, but a perfume's colours still come and go in a short fade.
  if (level === "reduced") return scent || PERFUME.test(to) ? { parts: new Set(partsOf(root)), copy: null, scent } : null;
  return { parts: new Set(partsOf(root)), copy: level === "full" ? copyOf(root) : null, scent };
}

/** A perfume's colours, held on to while they fade: its page has taken their values with it by then. */
const SCENT_VALUES = ["--g1", "--g2", "--g3"];
function copyScent(root: HTMLElement): HTMLElement | null {
  const scent = root.querySelector<HTMLElement>(".scent");
  if (!scent) return null;
  const copy = scent.cloneNode(true) as HTMLElement;
  copy.removeAttribute("data-scent");
  copy.dataset.leaving = "";
  const now = getComputedStyle(scent);
  for (const name of SCENT_VALUES) copy.style.setProperty(name, now.getPropertyValue(name));
  return copy;
}

/** Fades them over the page that has come. */
function leaveScent(root: HTMLElement, scent: HTMLElement): void {
  root.before(scent);
  const fade = scent.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, easing: EASE.enter, fill: "forwards" });
  const gone = () => scent.remove();
  fade.finished.then(gone, gone);
}

/** The page as a picture of itself: nothing in it can be pressed, found by name, or taken for a part of the next page. */
function copyOf(root: HTMLElement): HTMLElement {
  const { left, top, width } = root.getBoundingClientRect();
  const side = getComputedStyle(root);
  const copy = document.createElement("div");
  copy.append(...[...root.children].map((child) => child.cloneNode(true)));
  // A perfume's colours go by themselves, and its <style> would go on colouring the whole app.
  copy.querySelectorAll("dialog, .scent, style").forEach((one) => one.remove());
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
export function playPage(root: HTMLElement, { parts: before, copy, scent }: Leaving, from: string, to: string): void {
  if (scent) leaveScent(root, scent);
  if (isAlone(to)) return;
  if (PERFUME.test(to) && (from === "/brain/media" || PERFUME.test(from))) return openScent(root, before, copy);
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

/** From its shelf to its page: this replaces Glide and Depth here. In Calm the page only fades in. */
function openScent(root: HTMLElement, before: Set<Element>, copy: HTMLElement | null): void {
  const from = pressed && Date.now() - pressed.at < PRESS_LASTS_MS ? pressed.bottle : null;
  pressed = null;
  const scent = root.querySelector<HTMLElement>(".scent");
  const bottle = root.querySelector<HTMLElement>(".scent-bottle");
  const fade = { duration: duration("fast"), easing: EASE.enter };
  if (!copy || !from || !scent || !bottle) {
    scent?.animate([{ opacity: 0 }, { opacity: 1 }], fade);
    partsOf(root).filter((part) => !before.has(part)).forEach((part) => part.animate([{ opacity: 0 }, { opacity: 1 }], fade));
    return;
  }
  root.before(copy);
  partsOf(copy).forEach((part) => part.animate([{ opacity: 1 }, { opacity: 0 }], { ...fade, fill: "forwards" }));
  setTimeout(() => copy.remove(), fade.duration);
  const [x, y] = [from.left + from.width / 2, from.top + from.height / 2];
  const at = `at ${x}px ${y}px`;
  scent.animate([{ clipPath: `circle(0px ${at})` }, { clipPath: `circle(${Math.hypot(window.innerWidth, window.innerHeight)}px ${at})` }], { duration: SPREAD_MS, easing: EASE.calm });
  const box = bottle.getBoundingClientRect();
  bottle.style.transformOrigin = "0 0";
  bottle.animate([{ transform: `translate(${from.left - box.left}px, ${from.top - box.top}px) scale(${from.width / box.width})` }, { transform: "none" }], { duration: BOTTLE_MS, easing: EASE.calm });
  partsOf(root).filter((part) => !part.contains(bottle)).forEach((part) => part.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: 120, easing: EASE.enter, fill: "backwards" }));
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
