"use client";

import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { useAppLook } from "@/components/useAppLook";
import { lookFor, type Looks, type PageState } from "@/lib/page-design";
import { pageMessage, type PageMessage } from "@/lib/page-design-messages";
import { reportDesign } from "@/server/actions/media-pages";

/** How long a design has to be ready. */
const READY_MS = 4000;
/** A picture's link lasts ten minutes. */
const LINKS_MS = 8 * 60_000;
const ASK_AGAIN_MS = 60_000;
const ERRORS_KEPT = 5;
const HIDDEN = "An error from a browser extension, or one the browser gives no details of. It’s probably not the design’s, so only look for it if something doesn’t work.";

/** What he pressed on the page, for a title or collection that is really on it. */
export type Pressed = Exclude<PageMessage, { type: "ready" | "error" | "hidden" | "check" | "links" }>;
export type Room = { top: number; bottom: number };

type Props = {
  name: string;
  design: { pageId: number; versionId: number; looks: Looks };
  page: PageState;
  /** What the app's own buttons and bars cover. */
  room: Room;
  /** How far down he was. Asked once, when the page is ready for it. */
  cameFrom: () => number;
  onPress: (pressed: Pressed, frame: DOMRect) => void;
  /** It can't be shown. `late`: it was slow, so it may be fine next time. */
  onBroken: (reason: string) => void;
};

/**
 * A page Claude designed. Nobody has read its code, so it runs without an origin: no cookies, no storage, no network. All
 * there is between it and the app is one line of messages. Each one is checked, and what it asks for is only done for
 * what stands on this page, and only after a press.
 */
export function DesignFrame({ name, design, page, room, cameFrom, onPress, onBroken }: Props) {
  const router = useRouter();
  const frame = useRef<HTMLIFrameElement>(null);
  const port = useRef<MessagePort | null>(null);
  const sent = useRef("");
  const state = useRef<"loading" | "ready" | "broken">("loading");
  const found = useRef({ errors: [] as string[], faults: [] as string[], checked: false });
  const linksFrom = useRef(0);
  const [ready, setReady] = useState(false);
  const { look, calm } = useAppLook()!;
  const shownIn = lookFor(design.looks, look);
  // Turned light or dark later on, it's told. Another address would load it again.
  const [address] = useState(`/api/media-page/${design.pageId}?v=${design.versionId}&look=${shownIn}${calm ? "&calm" : ""}`);
  const news = JSON.stringify({ page, look: shownIn, calm, room });

  const send = useEffectEvent((from = 0) => {
    if (!port.current || (sent.current === news && from === 0)) return;
    sent.current = news;
    port.current.postMessage({ ...JSON.parse(news), scrolled: from });
  });
  const report = useEffectEvent((broken: string | null, late = false) => {
    const { errors, faults } = found.current;
    void reportDesign(design.pageId, { versionId: design.versionId, broken, late, faults: [...errors, ...faults].slice(0, 12) }).catch(() => {});
  });
  const fail = useEffectEvent((reason: string, late = false) => {
    if (state.current === "broken") return;
    state.current = "broken";
    report(reason, late);
    onBroken(reason);
  });
  const renewLinks = useEffectEvent((after: number) => {
    if (Date.now() - linksFrom.current < after) return;
    linksFrom.current = Date.now();
    router.refresh();
  });

  const keep = useEffectEvent((error: string) => {
    const { errors, checked } = found.current;
    if (errors.length === ERRORS_KEPT || errors.includes(error)) return;
    errors.push(error);
    if (checked) report(null);
  });

  const hear = useEffectEvent((raw: unknown) => {
    const { success, data: message } = pageMessage.safeParse(raw);
    if (!success || state.current === "broken") return;
    switch (message.type) {
      case "ready":
        state.current = "ready";
        return setReady(true);
      case "error":
        if (state.current === "loading") return fail(`A script error: ${message.message}`);
        return keep(`A script error: ${message.message}`);
      case "hidden":
        // Not a reason to take the page away: a design that really broke has a part missing, or never gets ready.
        return keep(HIDDEN);
      case "check":
        if (message.missing.length > 0) return fail(`${message.missing.map((part) => `<${part}>`).join(", ")} can't be seen at ${window.innerWidth} px.`);
        found.current = { ...found.current, faults: message.faults, checked: true };
        return report(null);
      case "links":
        return renewLinks(ASK_AGAIN_MS);
    }
    // A page can't press for him: its messages only count right after he did.
    if (navigator.userActivation && !navigator.userActivation.isActive) return;
    const isHere = message.type === "collection" ? page.collections.some(({ id }) => id === message.id) : message.type === "write" ? message.index < page.write.length : "id" in message ? page.titles.some(({ id }) => id === message.id) : true;
    if (isHere) onPress(message, frame.current!.getBoundingClientRect());
  });

  // Before the browser goes on: a moment later the frame may have loaded, and leaving its page would count as the first load.
  useLayoutEffect(() => {
    linksFrom.current = Date.now();
    const inside = frame.current!.contentWindow!;
    const onMessage = ({ source, data }: MessageEvent) => {
      if (source !== inside || data !== "lo-hello" || port.current) return;
      const line = new MessageChannel();
      port.current = line.port1;
      line.port1.onmessage = (event) => hear(event.data);
      inside.postMessage("lo-port", "*", [line.port2]);
      send(cameFrom());
    };
    let loads = 0;
    // A second one means it went somewhere else, and what is there isn't the design any more.
    const onLoad = () => ++loads > 1 && fail("It tried to leave its own page.");
    const element = frame.current!;
    const onSeen = () => document.visibilityState === "visible" && renewLinks(LINKS_MS);
    window.addEventListener("message", onMessage);
    element.addEventListener("load", onLoad);
    document.addEventListener("visibilitychange", onSeen);
    // In case it said hello before anyone was listening.
    inside.postMessage("lo-hello?", "*");
    const timer = setTimeout(() => state.current === "loading" && fail("It took longer than four seconds to load.", true), READY_MS);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      element.removeEventListener("load", onLoad);
      document.removeEventListener("visibilitychange", onSeen);
      port.current?.close();
      port.current = null;
    };
    // Once for the frame's life: everything it reads later goes through the events above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => send(), [news]);

  return (
    <iframe
      ref={frame}
      data-design
      title={name}
      src={address}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      className={`fixed inset-y-0 right-0 left-0 h-full w-full border-0 transition-opacity duration-base desk:left-(--sidebar) desk:w-[calc(100%-var(--sidebar))] ${ready ? "opacity-100" : "opacity-0"}`}
    />
  );
}
