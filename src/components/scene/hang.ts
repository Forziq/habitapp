// Puts a scene on a page: measures what stands there, draws the pieces once, and lets the browser move the finished drawings.
import { duration, EASE, motionLevel } from "@/lib/motion";
import type { Ground } from "@/lib/poster-ground";
import type { SceneRecipe } from "@/lib/scene";
import { behind, fitHaze, hazeColour, inFront, inTheWay, seeded, SOFT, STRAY, sway, type Field, type Piece, type Rect } from "@/lib/scene-pieces";
import { isCurved, lookOf, paint, paintBackdrop, shadow, shadowOffset, sheet, soften, throwsShadow, type Look, type Sheet } from "./paint";
import { isSmall, measure, POSTER } from "./room";

/** The most that moves at once. Pieces beyond that hang still. */
const MOVING = { phone: 50, desktop: 75, /** Six of these are on the screen together. */ small: 14 };
const FADE_MS = 700;
/** After a change of the page: until it has settled. */
const SETTLE_MS = 160;
/** A piece on a canvas of its own keeps this much room round it. */
const MARGIN = 2;
const BLUR = { far: 1.1, large: 2.2, close: 8, shadow: 3.5 };

type Places = { /** Behind the poster and the words. */ back: HTMLElement; /** In front of them. */ front: HTMLElement; /** All of the page. */ page: HTMLElement };
/** Drawings that move as one, and the pieces on them. */
type Group = { pieces: Piece[]; canvases: HTMLCanvasElement[]; draw: (pieces: Piece[]) => void; stray: number };

const around = ({ x, y, radius }: Piece, room: number): Rect => ({ l: x - radius - room, t: y - radius - room, r: x + radius + room, b: y + radius + room });
const breathe = () => new Promise<void>((done) => setTimeout(done));

/** Hangs a scene and looks after it. Returns what to call when the page goes. */
export function hangScene({ back, front, page }: Places, scene: SceneRecipe, ground: Ground): () => void {
  const poster = page.querySelector<HTMLElement>(POSTER);
  const shade = document.createElement("span");
  shade.className = "scene-shade";
  shade.ariaHidden = "true";
  const look = lookOf(scene, ground);
  const small = isSmall(page);
  /** A page shown small needs fewer pixels. */
  const sharp = small ? 0.5 : 1;
  let round = 0;
  let groups: Group[] = [];
  let drawn: { width: number; poster: string } | null = null;
  const moves = new Map<Element, Animation[]>();

  // Out of sight, or with the app in the background, nothing moves.
  const seen = new Set<Element>();
  const pace = () => moves.forEach((own, target) => own.forEach((one) => (seen.has(target) && !document.hidden ? one.play() : one.pause())));
  const sight = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) if (isIntersecting) seen.add(target); else seen.delete(target);
    pace();
  }, { rootMargin: "40px" });

  function clear(): void {
    round++;
    sight.disconnect();
    seen.clear();
    moves.clear();
    groups = [];
    for (const place of [back, front, shade]) {
      // iPhones give a canvas's memory back only once it has no size.
      place.querySelectorAll("canvas").forEach((one) => (one.width = 0));
      place.replaceChildren();
    }
  }

  function posterAt(rect: Rect | null): string {
    return rect ? [rect.l, rect.t, rect.r].map(Math.round).join() : "";
  }

  async function draw(): Promise<void> {
    clear();
    const own = round;
    const { room } = measure(page, back.parentElement!);
    drawn = { width: room.width, poster: posterAt(room.poster) };
    const { width, height, wide } = room;
    for (const place of [back, front]) place.style.height = `${height}px`;
    // Nothing shows until all of it is there.
    for (const place of [back, front, shade]) place.style.opacity = "0";
    if (poster && room.poster) poster.append(shade);
    let left = motionLevel() === "full" ? (small ? MOVING.small : wide ? MOVING.desktop : MOVING.phone) : 0;
    const animate = (canvases: HTMLCanvasElement[], frames: Keyframe[], options: KeyframeAnimationOptions, sightedBy: Element) => {
      if (left < canvases.length || frames.length === 0) return;
      left -= canvases.length;
      const list = moves.get(sightedBy) ?? [];
      for (const canvas of canvases) {
        const one = canvas.animate(frames, { iterations: Infinity, ...options });
        one.pause();
        list.push(one);
      }
      moves.set(sightedBy, list);
    };

    const haze = document.createElement("div");
    haze.className = "scene-haze";
    haze.style.background = fitHaze(scene.haze, room, ground).map(({ strength, x, y, w, h, ...patch }) => `radial-gradient(${w * 100}% ${h * 100}% at ${x * 100}% ${y * 100}%, color-mix(in srgb, ${hazeColour(patch as SceneRecipe["haze"][number])} ${strength * 100}%, transparent), transparent)`).join(", ");
    back.append(haze);
    if (scene.backdrop.length > 0) {
      const far = sheet({ l: 0, t: 0, r: width, b: height }, sharp);
      scene.backdrop.forEach((shape) => paintBackdrop(far.pen, shape, width, height));
      back.append(far.canvas);
    }

    for (const field of behind(scene, room, ground)) {
      const canvas = drawField(field, look, scene.details.length, sharp);
      const holder = document.createElement("div");
      holder.className = "scene-field";
      const mask = maskOf(scene.details[field.detail].where, field.step !== null, room.goesOn, room.poster, width);
      if (mask) holder.style.maskImage = mask;
      holder.append(canvas);
      back.append(holder);
      if (field.step) animate([canvas], [{ transform: "none" }, { transform: `translate(${field.step[0]}px, ${field.step[1]}px)` }], { duration: field.seconds * 1000 }, back);
      await breathe();
      if (own !== round) return;
    }

    const { flocks, large, close } = inFront(scene, room, ground);
    const random = seeded(scene.seed.front);
    const shadowBox: Rect | null = room.poster && { l: 0, t: 0, r: room.poster.r - room.poster.l, b: room.poster.b - room.poster.t };
    const onPoster = (one: Piece): Piece => ({ ...one, x: one.x - room.poster!.l, y: one.y - room.poster!.t });
    const shadowsOf = (pieces: Piece[], { pen }: Sheet) => pieces.filter((one) => throwsShadow(look, one)).forEach((one) => shadow(pen, onPoster(one), shadowOffset(look, one), isCurved(look, one)));

    // Small ones float in flocks, and each takes its shadows along.
    const fine = Math.min(2, window.devicePixelRatio || 1) * sharp;
    for (const { detail, pieces } of flocks) {
      if (pieces.length === 0) continue;
      const above = sheet({ l: 0, t: 0, r: width, b: height }, fine);
      const under = shadowBox && sheet(shadowBox, 0.5);
      const group: Group = {
        pieces, stray: STRAY.small,
        canvases: under ? [above.canvas, under.canvas] : [above.canvas],
        draw: (now) => {
          for (const { pen, canvas } of under ? [above, under] : [above]) {
            pen.save();
            pen.setTransform(1, 0, 0, 1, 0, 0);
            pen.clearRect(0, 0, canvas.width, canvas.height);
            pen.restore();
          }
          now.forEach((one) => paint(above.pen, one, look));
          if (under) {
            shadowsOf(now, under);
            soften(under, BLUR.shadow);
          }
        },
      };
      group.draw(pieces);
      groups.push(group);
      front.append(above.canvas);
      if (under) shade.append(under.canvas);
      const { move, speed } = scene.details[detail];
      animate(group.canvases, sway(move, STRAY.small, 0, random), swing(random, 7, 11, speed), front);
      await breathe();
      if (own !== round) return;
    }

    // The close and the large ones each float and turn by themselves.
    for (const [list, soft, blur, stray, turn, sharpness] of [[close, SOFT.close, BLUR.close, STRAY.close, 9, 0.5 * sharp], [large, SOFT.large, BLUR.large, STRAY.large, 16, Math.min(1.5, fine)]] as const) {
      for (const one of list) {
        const above = sheet(around(one, soft + MARGIN), sharpness);
        paint(above.pen, one, look);
        soften(above, blur);
        const canvases = [above.canvas];
        const falls = list === large && room.poster && throwsShadow(look, one) && touches(one, room.poster);
        if (falls) {
          const [dx, dy] = shadowOffset(look, one);
          const on = onPoster(one);
          const under = sheet(around({ ...on, x: on.x + dx, y: on.y + dy }, BLUR.shadow * 2 + MARGIN), 0.5);
          shadow(under.pen, on, [dx, dy], isCurved(look, one));
          soften(under, BLUR.shadow);
          shade.append(under.canvas);
          canvases.push(under.canvas);
        }
        front.append(above.canvas);
        groups.push({ pieces: [one], canvases, stray: stray + soft, draw: (now) => now.length === 0 && canvases.forEach((canvas) => canvas.remove()) });
        const { move, speed } = scene.details[one.detail];
        animate(canvases, sway(move, stray, turn, random), swing(random, 9, 15, speed), above.canvas);
      }
      await breathe();
      if (own !== round) return;
    }

    moves.forEach((_, target) => sight.observe(target));
    const fade = { duration: motionLevel() === "reduced" ? duration("fast") : FADE_MS, easing: EASE.soft };
    for (const place of [back, front, shade]) {
      place.dataset.drawn = "";
      place.style.opacity = "";
      place.animate([{ opacity: 0 }, { opacity: 1 }], fade);
    }
  }

  /** The page has changed under them: those that would touch something small now go, and the others stay where they are. */
  function tidy(): void {
    if (!drawn) return;
    const { room } = measure(page, back.parentElement!);
    if (Math.abs(room.width - drawn.width) > 1 || posterAt(room.poster) !== drawn.poster) return void start();
    for (const group of groups) {
      const stay = group.pieces.filter((one) => !inTheWay(one, room.quiet, group.stray));
      if (stay.length === group.pieces.length) continue;
      group.pieces = stay;
      group.draw(stay);
    }
  }

  const start = () => void draw().catch((error) => {
    clear();
    void import("@sentry/nextjs").then(({ captureException }) => captureException(error));
    console.error("A title's scene couldn't be drawn", error);
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(tidy, SETTLE_MS);
  };
  const changes = new MutationObserver((records) => records.some(({ target }) => !(target instanceof Element && target.closest(".scene-shade, [data-backdrop], [data-poster]"))) && later());
  const sizes = new ResizeObserver(later);
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  changes.observe(page, { childList: true, subtree: true, characterData: true });
  sizes.observe(page);
  calm.addEventListener("change", start);
  document.addEventListener("visibilitychange", pace);
  start();

  return () => {
    clearTimeout(timer);
    changes.disconnect();
    sizes.disconnect();
    calm.removeEventListener("change", start);
    document.removeEventListener("visibilitychange", pace);
    clear();
    shade.remove();
  };
}

const swing = (random: () => number, least: number, most: number, speed: number): KeyframeAnimationOptions => {
  const time = ((least + random() * (most - least)) * 1000) / speed;
  return { duration: time, delay: -random() * time, easing: "linear" };
};
const touches = ({ x, y, radius }: Piece, { l, t, r, b }: Rect) => x > l - radius && x < r + radius && y > t - radius && y < b + radius;

/** What goes by shows only where it belongs, and fades towards the end of a drawing that stops before the page does. */
function maskOf(where: SceneRecipe["details"][number]["where"], goesBy: boolean, goesOn: boolean, poster: Rect | null, width: number): string | null {
  if (goesBy && where === "top") return "linear-gradient(#000 25%, transparent 50%)";
  if (goesBy && where === "bottom") return "linear-gradient(transparent 48%, #000 75%)";
  if (goesBy && where === "sides") return "linear-gradient(90deg, #000 10%, transparent 26%, transparent 74%, #000 90%)";
  if (goesBy && where === "poster" && poster) return `radial-gradient(${Math.min(width, (poster.r - poster.l) * 1.1)}px ${(poster.b - poster.t) * 0.85}px at ${(poster.l + poster.r) / 2}px ${(poster.t + poster.b) / 2}px, #000 65%, transparent)`;
  return goesOn ? "linear-gradient(#000 60%, transparent)" : null;
}

/** Many of the far ones look alike, so they're stamped from a few soft drawings. */
const STAMPS = 10;

function drawField({ box, pieces, far, step }: Field, look: Look, details: number, share: number): HTMLCanvasElement {
  // Several fields share the memory one would take.
  const sharp = (far ? 1 : step ? 1.5 : 2) / Math.sqrt(details);
  const field = sheet(box, Math.min(sharp, window.devicePixelRatio || 1) * share);
  if (!far) pieces.forEach((one) => paint(field.pen, one, look));
  else {
    const byColour = Map.groupBy(pieces, ({ colour }) => colour);
    for (const same of byColour.values()) {
      const stamps = same.slice(0, STAMPS).map((one) => {
        const stamp = sheet(around({ ...one, x: 0, y: 0 }, BLUR.far * 3), 2);
        paint(stamp.pen, { ...one, x: 0, y: 0, turn: 0, alpha: 1 }, { ...look, details: look.details.map((detail) => ({ ...detail, rim: false })) });
        soften(stamp, BLUR.far);
        return { canvas: stamp.canvas, size: one.size, half: one.radius + BLUR.far * 3 };
      });
      same.forEach((one, i) => {
        const { canvas, size, half } = stamps[i % stamps.length];
        const reach = (half * one.size) / size;
        field.pen.save();
        field.pen.translate(one.x, one.y);
        field.pen.rotate(one.turn);
        field.pen.globalAlpha = one.alpha;
        field.pen.drawImage(canvas, -reach, -reach, 2 * reach, 2 * reach);
        field.pen.restore();
      });
    }
  }
  return field.canvas;
}
