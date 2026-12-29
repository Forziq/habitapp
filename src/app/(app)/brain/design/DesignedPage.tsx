"use client";

import { ChevronLeft } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Menu, type MenuItem } from "@/components/Menu";
import { rememberPoster } from "@/components/shell/page-motion";
import type { Route } from "@/lib/collections";
import { collectionHref, type MediaStatus } from "@/lib/media";
import { barsLook, type PageState } from "@/lib/page-design";
import type { PageDesign } from "@/server/services/media-pages";
import type { Pressed, Room } from "./DesignFrame";
import "@/components/page-wash.css";

/** Only on a page that has a design, and never on the server: it needs the screen to say how much room there is. */
const DesignFrame = dynamic(() => import("./DesignFrame").then((module) => module.DesignFrame), { ssr: false });

const GAP = 12;
/** The tab bar's middle button stands out above it. */
const ABOVE_TABS = 34;
const DESKTOP_FOOT = 40;

/** Where he was on a page when he opened something from it, for when he comes back. */
const left = new Map<number, number>();

export type Actions = {
  move: (id: number, status: MediaStatus) => void;
  stars: (id: number, stars: number | null) => void;
  route: (route: Route) => void;
  pick: () => void;
  write: (index: number) => void;
  /** A title's own page. */
  hrefOf: (id: number) => string;
};

type Props = {
  name: string;
  back: { href: string; label: string };
  menu: MenuItem[];
  design: NonNullable<PageDesign["inUse"]>;
  page: PageState;
  act: Actions;
  onBroken: (reason: string) => void;
};

/** A page the way Claude designed it, from edge to edge. The app keeps the way back, the menu and its bars, in the design's own colours. */
export function DesignedPage({ name, back, menu, design, page, act, onBroken }: Props) {
  const router = useRouter();
  const bar = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<Room | null>(null);
  const bars = barsLook(design.looks);

  useEffect(() => {
    const measure = () => {
      // The sidebar has the same name, and is there on the phone too, only not shown.
      const tabs = [...document.querySelectorAll<HTMLElement>("nav[aria-label=Main]")].find((nav) => nav.getBoundingClientRect().top > window.innerHeight / 2);
      const top = Math.round(bar.current!.getBoundingClientRect().bottom + GAP);
      const bottom = tabs ? tabs.offsetHeight + ABOVE_TABS : DESKTOP_FOOT;
      setRoom((before) => (before?.top === top && before.bottom === bottom ? before : { top, bottom }));
    };
    const watcher = new ResizeObserver(measure);
    watcher.observe(bar.current!);
    watcher.observe(document.documentElement);
    return () => watcher.disconnect();
  }, []);

  function onPress(pressed: Pressed, frame: DOMRect) {
    if (pressed.type === "open" || pressed.type === "collection") {
      const href = pressed.type === "open" ? act.hrefOf(pressed.id) : collectionHref(pressed.id);
      const box = pressed.type === "open" && pressed.box && pressed.box.width > 0 ? new DOMRect(pressed.box.x + frame.x, pressed.box.y + frame.y, pressed.box.width, pressed.box.height) : null;
      left.set(design.pageId, pressed.scrolled);
      rememberPoster(new URL(href, window.location.href).pathname, box);
      router.push(href);
    } else if (pressed.type === "move") act.move(pressed.id, pressed.status);
    else if (pressed.type === "stars") act.stars(pressed.id, pressed.stars);
    else if (pressed.type === "route") act.route(pressed.route);
    else if (pressed.type === "write") act.write(pressed.index);
    else act.pick();
  }

  function cameFrom(): number {
    const from = left.get(design.pageId) ?? 0;
    left.delete(design.pageId);
    return from;
  }

  return (
    <>
      <style data-wash-style>{bars.css}</style>
      <div data-wash data-ground={bars.only ?? "both"} data-backdrop aria-hidden className="page-wash page-sky" />
      {room && <DesignFrame key={design.versionId} name={name} design={design} page={page} room={room} cameFrom={cameFrom} onPress={onPress} onBroken={onBroken} />}
      <div ref={bar} className="pointer-events-none fixed top-[calc(env(safe-area-inset-top)+8px)] right-4 left-4 z-20 flex justify-between desk:top-5 desk:right-6 desk:left-[calc(var(--sidebar)+24px)]">
        <Link href={back.href} aria-label={`Back to ${back.label}`} className="pointer-events-auto inline-flex h-11 items-center gap-0.5 rounded-button border border-line bg-ground pl-2 pr-3.5 text-control font-medium text-ink">
          <ChevronLeft aria-hidden strokeWidth={1.8} className="size-5" />
          {back.label}
        </Link>
        <span className="pointer-events-auto rounded-button bg-ground"><Menu label="More actions" items={menu} /></span>
      </div>
    </>
  );
}
