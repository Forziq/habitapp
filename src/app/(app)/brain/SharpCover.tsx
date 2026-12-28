"use client";

import { useEffect, useState } from "react";
import type { ImageLinks } from "@/server/media-links";

/** By then the poster has glided to its place. */
const SETTLED_MS = 700;

/** A big cover: its small copy at once, because the large one would stutter on its way in, and the large one in its place after that. */
export function SharpCover({ cover }: { cover: ImageLinks }) {
  const [sharp, setSharp] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    const timer = setTimeout(() => {
      const image = new Image();
      image.src = cover.full;
      // Decoded first, so swapping them costs nothing. One that can't be had leaves the small one.
      image.decode().then(() => !gone && setSharp(cover.full), () => {});
    }, SETTLED_MS);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [cover.full]);
  // eslint-disable-next-line @next/next/no-img-element -- a signed link to the app's own storage
  return <img src={sharp ?? cover.thumb} alt="" className="size-full object-cover" />;
}
