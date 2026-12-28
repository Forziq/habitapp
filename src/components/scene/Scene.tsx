"use client";

import { useEffect, useRef } from "react";
import type { Ground } from "@/lib/poster-ground";
import type { SceneRecipe } from "@/lib/scene";
import { landed } from "../shell/page-motion";
import "./scene.css";

/**
 * What hangs in the air round a title's poster, drawn from its recipe (lib/scene.ts). Decoration only: it can't be pressed
 * or read out. It comes once the poster has glided to its place.
 */
export function Scene({ scene, ground }: { scene: SceneRecipe; ground: Ground }) {
  const back = useRef<HTMLDivElement>(null);
  const front = useRef<HTMLDivElement>(null);
  // The same recipe in a new object, after a save, isn't a reason to draw it again.
  const key = JSON.stringify([scene, ground]);

  useEffect(() => {
    const [recipe, colours] = JSON.parse(key) as [SceneRecipe, Ground];
    let gone = false;
    let leave: (() => void) | undefined;
    void Promise.all([import("./hang"), landed()]).then(([{ hangScene }]) => {
      const page = front.current?.closest("main");
      if (!gone && page && back.current && front.current) leave = hangScene({ back: back.current, front: front.current, page }, recipe, colours);
    });
    return () => {
      gone = true;
      leave?.();
    };
  }, [key]);

  return (
    <>
      <div data-wash data-ground={ground.side} data-backdrop aria-hidden className="page-wash page-sky"><div ref={back} className="scene-back" /></div>
      <div ref={front} data-backdrop aria-hidden className="scene-front" />
    </>
  );
}
