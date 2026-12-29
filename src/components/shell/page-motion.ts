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
    // What lies behind the page moves by its own rules (openLook, leaveWash).
    if (element.tagName === "DIALOG" || element.matches("[data-backdrop], style")) return;
    // A few loose words, such as a count beside a heading, are a part too.
    if (!element.matches(PART) && element.childElementCount > 0) return [...element.children].forEach(visit);
    const { top, bottom, width } = element.getBoundingClientRect();
    if (width > 0 && bottom > 0 && top < window.innerHeight) found.push(element as HTMLElement);
    // Scrolled away, a header still has its bar and its buttons at the top of the screen.
    else if (element.tagName === "HEADER") found.push(...[...element.children].filter((child): child is HTMLElement => getComputedStyle(child).position === "fixed"));
  };
  [...root.children].forEach(visit);
  return found;
}

/** Rows that grow into the page they open. */
const GROWS = /^\/(?:grow\/goals|brain\/(?:ideas|lessons|memories|people)|track\/trading|habits)\/\d+$/;
/** A perfume and a title open in a way of their own: the bottle or the poster glides from where it stood, and the page's colours spread from there. */
const PERFUME = /^\/brain\/perfumes\/\d+$/;
const TITLE = /^\/brain\/(?:media|books)\/\d+$/;
/** Its posters lead to titles and back, so they glide here too. */
const COLLECTION = /^\/brain\/collections\/\d+$/;
const hasLook = (path: string) => PERFUME.test(path) || TITLE.test(path) || COLLECTION.test(path);
/** What glides, and where it lands. */
const PICTURE = ".bottle, [data-poster]";
const LANDS = ".scent-bottle, [data-poster=big]";
const GLIDE_MS = 620;
const SPREAD_MS = 900;
const FADE_MS = 350;
type Pressed = { path: string; at: number; picture: DOMRect | null; box: DOMRect; words: { text: string; box: DOMRect; size: number }[] };
let pressed: Pressed | null = null;
const PRESS_LASTS_MS = 5000;

/** Remembers the row that was pressed, before its page comes. */
export function rememberRow(event: MouseEvent): void {
  // Whatever comes of a press isn't a way back.
  pageIsUp();
  const link = (event.target as Element).closest?.("a[href]");
  pressed = null;
  if (!(link instanceof HTMLAnchorElement) || !(GROWS.test(link.pathname) || hasLook(link.pathname))) return;
  const row = link.closest("li, .row") ?? link;
  // Beside a poster its words are a link too, and the way back to a collection starts from the big one.
  const picture = link.querySelector(PICTURE) ?? link.closest("li, section")?.querySelector(PICTURE) ?? (COLLECTION.test(link.pathname) ? document.querySelector(LANDS) : null);
  pressed = {
    path: link.pathname,
    at: Date.now(),
    box: row.getBoundingClientRect(),
    picture: picture?.getBoundingClientRect() ?? null,
    words: [...row.querySelectorAll("span, h3, b")].map((one) => ({ text: one.textContent!.trim(), box: one.getBoundingClientRect(), size: parseFloat(getComputedStyle(one).fontSize) })),
  };
}

/** The same for a poster on a page Claude designed: what is pressed in there can't be seen from here. */
export function rememberPoster(path: string, box: DOMRect | null): void {
  pageIsUp();
  pressed = { path, at: Date.now(), box: box ?? new DOMRect(), picture: box, words: [] };
}

export type Leaving = { parts: Set<Element>; copy: HTMLElement | null; wash: HTMLElement | null };

/** Before the old page goes: what is on it, and a copy that can still be seen on its way out. */
export function beforeLeaving(root: HTMLElement, to: string): Leaving | null {
  const level = motionLevel();
  if (!cameByLink()) return null;
  const wash = copyWash(root);
  // Without motion nothing moves, but a page's own colours still come and go in a short fade.
  if (level === "reduced") return wash || PERFUME.test(to) || TITLE.test(to) ? { parts: new Set(partsOf(root)), copy: null, wash } : null;
  return { parts: new Set(partsOf(root)), copy: level === "full" ? copyOf(root) : null, wash };
}

/** A page's own colours, held on to while they fade: it has taken their values with it by then. */
const WASH_VALUES = ["--g1", "--g2", "--g3", "--page-sky", "--page-foot"];
function copyWash(root: HTMLElement): HTMLElement | null {
  const wash = root.querySelector<HTMLElement>(".page-wash");
  if (!wash) return null;
  const copy = wash.cloneNode(true) as HTMLElement;
  copy.removeAttribute("data-wash");
  copy.removeAttribute("data-ground");
  copy.dataset.leaving = "";
  const now = getComputedStyle(wash);
  // A scene's drawings can't be copied, so the ones in front of the page and behind it go along themselves.
  copy.querySelector(".scene-back")?.replaceChildren(...[wash.firstElementChild!, ...root.querySelectorAll(".scene-front")].flatMap((place) => [...place.childNodes]));
  for (const name of WASH_VALUES) copy.style.setProperty(name, now.getPropertyValue(name));
  // One that scrolls with its page stays where it was on the screen.
  if (now.position === "absolute") {
    const { left, top, width, height } = wash.getBoundingClientRect();
    Object.assign(copy.style, { position: "fixed", inset: "auto", left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
  }
  return copy;
}

/** Fades them over the page that has come. */
function leaveWash(root: HTMLElement, wash: HTMLElement): void {
  root.before(wash);
  const fade = wash.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, easing: EASE.enter, fill: "forwards" });
  const gone = () => {
    // iPhones give a canvas's memory back only once it has no size.
    wash.querySelectorAll("canvas").forEach((one) => (one.width = 0));
    wash.remove();
  };
  fade.finished.then(gone, gone);
}

/** The page as a picture of itself: nothing in it can be pressed, found by name, or taken for a part of the next page. */
function copyOf(root: HTMLElement): HTMLElement {
  const { left, top, width } = root.getBoundingClientRect();
  const side = getComputedStyle(root);
  const copy = document.createElement("div");
  copy.append(...[...root.children].map((child) => child.cloneNode(true)));
  standInForDesign(root, copy);
  // Its own colours go by themselves, and their <style> would go on colouring the whole app.
  copy.querySelectorAll("dialog, .page-wash, style").forEach((one) => one.remove());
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

/** A designed page would load a second time in the copy, so only its ground goes along. */
function standInForDesign(root: HTMLElement, copy: HTMLElement): void {
  const [frame, wash] = [root.querySelector<HTMLElement>("[data-design]"), root.querySelector(".page-wash")];
  if (!frame || !wash) return;
  const [box, own] = [frame.getBoundingClientRect(), root.getBoundingClientRect()];
  const ground = document.createElement("div");
  Object.assign(ground.style, { position: "absolute", left: `${box.left - own.left}px`, top: `${box.top - own.top}px`, width: `${box.width}px`, height: `${box.height}px`, background: getComputedStyle(wash).backgroundColor });
  copy.querySelector("[data-design]")!.replaceWith(ground);
}

/** 1: on to something further down the sidebar or deeper in, −1: back up. */
export function directionOf(from: string, to: string): 1 | -1 {
  const [a, b] = [placeOrder(from), placeOrder(to)];
  if (a !== b) return b > a ? 1 : -1;
  return to.length >= from.length ? 1 : -1;
}

/** The new page is in place: moves it in, and the old one out behind it. */
export function playPage(root: HTMLElement, { parts: before, copy, wash }: Leaving, from: string, to: string): void {
  if (wash) leaveWash(root, wash);
  if (isAlone(to)) return;
  // A designed page comes in its own time, and has an entrance of its own if it wants one.
  if (root.querySelector("[data-design]")) {
    pressed = null;
    partsOf(root).filter((part) => !before.has(part)).forEach((part) => part.animate([{ opacity: 0 }, { opacity: 1 }], { duration: duration("fast"), easing: EASE.enter }));
    return;
  }
  if ((PERFUME.test(to) && (from === "/brain/media" || PERFUME.test(from))) || TITLE.test(to) || (COLLECTION.test(to) && picturePressed())) return openLook(root, before, copy, from);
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

const isFresh = (one: Pressed | null): one is Pressed => one !== null && Date.now() - one.at < PRESS_LASTS_MS;
const picturePressed = () => isFresh(pressed) && pressed.picture !== null;

/** Where the picture lands: the page's big one. Back in a collection it's the poster of the title he came from, if that's in sight. */
function landing(root: HTMLElement, from: string): HTMLElement | null {
  const own = TITLE.test(from) ? [...root.querySelectorAll<HTMLElement>(`li a[href^="${from}"] [data-poster]`)].find((one) => new URL(one.closest("a")!.href).pathname === from) : undefined;
  const place = own?.getBoundingClientRect();
  return own && place && place.bottom > 0 && place.top < window.innerHeight ? own : root.querySelector<HTMLElement>(LANDS);
}

let gliding: Promise<unknown> = Promise.resolve();
/** Once the picture of the page that is opening has glided to its place. */
export const landed = (): Promise<unknown> => gliding;

/** From where its picture stood to its page: this replaces Glide and Depth here. In Calm the page only fades in. */
function openLook(root: HTMLElement, before: Set<Element>, copy: HTMLElement | null, cameFrom: string): void {
  const from = isFresh(pressed) ? pressed.picture : null;
  pressed = null;
  const wash = root.querySelector<HTMLElement>(".page-wash");
  const picture = landing(root, cameFrom);
  const fade = { duration: duration("fast"), easing: EASE.enter };
  if (!copy || !from || !picture) {
    wash?.animate([{ opacity: 0 }, { opacity: 1 }], fade);
    partsOf(root).filter((part) => !before.has(part)).forEach((part) => part.animate([{ opacity: 0 }, { opacity: 1 }], fade));
    return;
  }
  root.before(copy);
  partsOf(copy).forEach((part) => part.animate([{ opacity: 1 }, { opacity: 0 }], { ...fade, fill: "forwards" }));
  setTimeout(() => copy.remove(), fade.duration);
  const [x, y] = [from.left + from.width / 2, from.top + from.height / 2];
  const at = `at ${x}px ${y}px`;
  wash?.animate([{ clipPath: `circle(0px ${at})` }, { clipPath: `circle(${Math.hypot(window.innerWidth, window.innerHeight)}px ${at})` }], { duration: SPREAD_MS, easing: EASE.calm });
  const box = picture.getBoundingClientRect();
  picture.style.transformOrigin = "0 0";
  const glide = picture.animate([{ transform: `translate(${from.left - box.left}px, ${from.top - box.top}px) scale(${from.width / box.width})` }, { transform: "none" }], { duration: GLIDE_MS, easing: EASE.calm });
  gliding = glide.finished.catch(() => {});
  partsOf(root).filter((part) => !part.contains(picture)).forEach((part) => part.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: 120, easing: EASE.enter, fill: "backwards" }));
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
