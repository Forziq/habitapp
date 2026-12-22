"use client";

import { useEffect, useRef } from "react";
import { useOnPress } from "./press";

type Net = { id: string; box: string; glow: number; threads: string; nodes: [x: number, y: number][]; className: string };

/** The first nodes breathe together, the rest half a breath later. */
const PHONE: Net = {
  id: "phone",
  box: "0 0 482 954",
  glow: 16,
  className: "desk:hidden",
  threads:
    "M70 110Q160 60 250 70M250 70Q350 90 410 150M70 110Q100 200 160 260M250 70Q200 170 160 260M160 260Q260 270 360 330M410 150Q400 240 360 330M160 260Q90 330 60 430M360 330Q300 400 250 470M60 430Q150 470 250 470M250 470Q350 500 430 560M250 470Q170 550 130 640M430 560Q380 640 320 700M130 640Q220 680 320 700M130 640Q80 740 70 830M320 700Q280 800 250 880M70 830Q160 880 250 880M250 880Q350 850 430 860",
  nodes: [[70, 110], [410, 150], [360, 330], [250, 470], [130, 640], [70, 830], [430, 860], [250, 70], [160, 260], [60, 430], [430, 560], [320, 700], [250, 880]],
};
const DESKTOP: Net = {
  id: "desktop",
  box: "0 0 1440 1040",
  glow: 22,
  className: "max-desk:hidden",
  threads:
    "M120 140Q260 80 420 90M420 90Q600 100 760 160M760 160Q940 90 1100 90M1100 90Q1260 110 1360 200M120 140Q170 280 260 380M420 90Q330 250 260 380M260 380Q440 380 620 420M760 160Q690 300 620 420M620 420Q800 360 980 360M1100 90Q1060 240 980 360M980 360Q1140 400 1280 470M1360 200Q1340 340 1280 470M260 380Q170 520 140 660M620 420Q520 560 480 700M140 660Q300 660 480 700M480 700Q650 640 820 640M980 360Q880 500 820 640M820 640Q1000 700 1160 760M1280 470Q1240 620 1160 760M140 660Q210 820 330 920M480 700Q400 820 330 920M330 920Q520 960 700 940M820 640Q760 800 700 940M700 940Q880 980 1050 960M1160 760Q1100 880 1050 960M1160 760Q1300 800 1400 880",
  nodes: [
    [120, 140], [760, 160], [1360, 200], [620, 420], [1280, 470], [480, 700], [1160, 760], [700, 940], [1400, 880],
    [420, 90], [1100, 90], [260, 380], [980, 360], [140, 660], [820, 640], [330, 920], [1050, 960],
  ],
};

function NetLayer({ id, box, glow, threads, nodes, className }: Net) {
  const ref = useRef<SVGSVGElement>(null);
  useOnPress(ref);
  const half = Math.ceil(nodes.length / 2);
  return (
    <svg ref={ref} viewBox={box} preserveAspectRatio="xMidYMid slice" className={`field-net ${className}`}>
      <defs>
        <radialGradient id={`glow-${id}`}>
          <stop offset="0" stopColor="var(--glow)" />
          <stop offset="1" stopColor="var(--glow)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <path d={threads} fill="none" stroke="var(--edge)" strokeLinecap="round" className="field-thread" />
      {[nodes.slice(0, half), nodes.slice(half)].map((group, i) => (
        <g key={i} className="field-glow" style={i === 1 ? { animationDelay: "-3.5s" } : undefined}>
          {group.map(([cx, cy]) => <circle key={`${cx} ${cy}`} cx={cx} cy={cy} r={glow} fill={`url(#glow-${id})`} className="field-node" />)}
        </g>
      ))}
      <g fill="var(--node)">
        {nodes.map(([cx, cy]) => <circle key={`${cx} ${cy}`} cx={cx} cy={cy} r={1.8} />)}
      </g>
    </svg>
  );
}

/** Soft colour, in the phone's places and the desktop's. Gradients, not blur filters. */
const BLOBS = [
  { colour: "--blob-indigo", delay: "0s", place: "-left-30 -top-22 size-105 desk:left-[8%] desk:-top-55 desk:size-180" },
  { colour: "--blob-teal", delay: "-15s", place: "left-42 top-[34%] size-100 desk:left-auto desk:-right-40 desk:top-30 desk:size-170" },
  { colour: "--blob-peach", delay: "-30s", place: "-left-28 top-[71%] size-110 desk:left-[34%] desk:top-[56%] desk:h-155 desk:w-190" },
  { colour: "--blob-lilac", delay: "-8s", place: "left-50 -top-15 size-75 desk:left-[56%] desk:-top-30 desk:size-130" },
];

/** The neural field behind the glass. It stays put while the page scrolls, and rests while the tab is hidden. */
export function NeuralField() {
  useEffect(() => {
    // On the page's root, so the dial's breathing rests too.
    const root = document.documentElement;
    const update = () => root.toggleAttribute("data-asleep", document.hidden);
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      document.removeEventListener("visibilitychange", update);
      root.removeAttribute("data-asleep");
    };
  }, []);
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
      {BLOBS.map(({ colour, delay, place }) => (
        <span key={colour} className={`field-blob ${place}`} style={{ background: `radial-gradient(closest-side, var(${colour}), transparent)`, animationDelay: delay }} />
      ))}
      <NetLayer {...PHONE} />
      <NetLayer {...DESKTOP} />
    </div>
  );
}
