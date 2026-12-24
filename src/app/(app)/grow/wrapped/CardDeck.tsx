"use client";

import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { IconButton } from "@/components/IconButton";
import { pressField } from "@/components/shell/press";
import { Thread } from "@/components/Steps";
import { motionLevel } from "@/lib/motion";
import { partOfFigure } from "@/lib/wrapped";

export type DeckCard = {
  key: string;
  title: string;
  /** The card's one number, as it's written. */
  figure?: string;
  /** What the figure counts. */
  words?: ReactNode;
  note?: ReactNode;
  /** A chart or covers, on one panel. */
  body?: ReactNode;
};

const COUNT_MS = 1100;
const SWIPE = 48;
/** The browser's own way back starts at the edge. */
const EDGE = 24;

/** One card at a time over the whole window. Next, a swipe or an arrow key goes on, and the field answers. */
export function CardDeck({ label, closeHref, cards, finish }: { label: string; closeHref: string; cards: DeckCard[]; finish: { href: string; label: string } }) {
  const [at, setAt] = useState(0);
  /** The first card is there at once; the others come in from their side. */
  const [came, setCame] = useState<"next" | "back" | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const last = at === cards.length - 1;
  const { key, title, figure, words, note, body } = cards[at];

  function go(step: 1 | -1) {
    const to = at + step;
    if (to < 0 || to >= cards.length) return;
    if (step === 1) pressField();
    setCame(step === 1 ? "next" : "back");
    setAt(to);
    window.scrollTo(0, 0);
    // The new card is read out, and the keyboard starts at its top.
    requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
  }

  const goOn = useRef(go);
  useEffect(() => {
    goOn.current = go;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || document.querySelector("dialog[open]")) return;
      if (event.key === "ArrowRight") goOn.current(1);
      if (event.key === "ArrowLeft") goOn.current(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function onPointerUp({ clientX, clientY }: PointerEvent) {
    if (!start.current) return;
    const across = clientX - start.current.x;
    const down = clientY - start.current.y;
    start.current = null;
    if (Math.abs(across) >= SWIPE && Math.abs(across) > Math.abs(down) * 1.5) go(across < 0 ? 1 : -1);
  }

  const done = <Button href={finish.href} className="flex-1 desk:flex-none">{finish.label}</Button>;
  return (
    <div
      onPointerDown={({ pointerType, clientX, clientY }) => {
        start.current = pointerType === "mouse" || clientX < EDGE ? null : { x: clientX, y: clientY };
      }}
      onPointerUp={onPointerUp}
      onPointerCancel={() => (start.current = null)}
      className="flex min-h-[calc(100dvh-2.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] touch-pan-y flex-col gap-5 desk:mx-auto desk:min-h-[calc(100dvh-5.5rem)] desk:max-w-160"
    >
      <header className="flex items-center justify-between gap-3">
        <p className="eyebrow text-ink-2!">{label} · {at + 1} of {cards.length}</p>
        <IconButton label="Close" href={closeHref} icon={<X aria-hidden strokeWidth={1.8} className="size-5" />} />
      </header>
      <Thread step={at} names={cards.map((card) => card.key)} />
      <div className="relative flex flex-1 flex-col">
        <section
          key={key}
          aria-labelledby="card-heading"
          data-back={came === "back" ? "" : undefined}
          data-first={came === "next" ? "" : undefined}
          className={`@container flex flex-1 flex-col justify-between gap-6 pt-3 max-desk:short:gap-4 max-desk:short:pt-0 desk:justify-start desk:gap-8 desk:pt-6 desk:short:gap-6 desk:short:pt-2 ${came ? "step-in" : ""}`}
        >
          <h1 ref={heading} id="card-heading" tabIndex={-1} className="text-display on-field outline-hidden!">{title}</h1>
          {(figure || words) && (
            <div>
              {figure && <Figure figure={figure} counts={came === "next"} />}
              {words && <p className="text-title on-field text-balance wrap-anywhere">{words}</p>}
              {note && <p className="on-field mt-1 text-sm text-ink-2 wrap-anywhere">{note}</p>}
            </div>
          )}
          {body && <Card hero className="p-5 desk:p-7">{body}</Card>}
        </section>
        {/* Beside the card, where there is room for them. */}
        <div className="max-desk:hidden">
          <span className="absolute -left-20 top-1/2 -translate-y-1/2"><IconButton label="Back" disabled={at === 0} onClick={() => go(-1)} icon={<ChevronLeft aria-hidden strokeWidth={1.8} className="size-5" />} /></span>
          {!last && <span className="absolute -right-20 top-1/2 -translate-y-1/2"><IconButton label="Next" variant="primary" onClick={() => go(1)} icon={<ChevronRight aria-hidden strokeWidth={1.8} className="size-5" />} /></span>}
        </div>
      </div>
      <div className="flex items-center gap-2.5 pt-1 desk:hidden">
        <Button variant="quiet" disabled={at === 0} onClick={() => go(-1)}>Back</Button>
        {last ? done : <Button onClick={() => go(1)} className="flex-1">Next</Button>}
      </div>
      {last && <div className="flex justify-end max-desk:hidden">{done}</div>}
    </div>
  );
}

/** As big as its card lets it be. It counts up once when the card comes in. */
function Figure({ figure, counts }: { figure: string; counts: boolean }) {
  const [part, setPart] = useState(counts ? 0 : 1);

  useEffect(() => {
    if (!counts) return;
    const still = motionLevel() === "reduced";
    let frame = 0;
    let from: number | null = null;
    const tick = (now: number) => {
      from ??= now;
      const gone = still ? 1 : Math.min(1, (now - from) / COUNT_MS);
      setPart(gone === 1 ? 1 : 1 - 2 ** (-10 * gone));
      if (gone < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [counts]);

  return (
    <p style={{ "--n": figure.length } as CSSProperties} data-counting={part < 1 ? "" : undefined} className="figure-wrapped on-field">
      <span className="sr-only">{figure}</span>
      <span aria-hidden>{partOfFigure(figure, part)}</span>
    </p>
  );
}
