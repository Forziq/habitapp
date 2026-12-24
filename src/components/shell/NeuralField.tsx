"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { useOnPress } from "./press";

type Point = [x: number, y: number];
type Net = {
  id: string;
  box: string;
  glow: number;
  threads: string;
  nodes: Point[];
  /** The same nodes on the two sides of Trading: on level lines, and apart on curved threads. */
  sides: { levels: string; dotted: string; curves: string; onLevels: Point[]; onCurves: Point[] };
  className: string;
};

/** The first nodes breathe together, the rest half a breath later. */
const PHONE: Net = {
  id: "phone",
  box: "0 0 482 954",
  glow: 16,
  className: "desk:hidden",
  threads:
    "M70 110Q160 60 250 70M250 70Q350 90 410 150M70 110Q100 200 160 260M250 70Q200 170 160 260M160 260Q260 270 360 330M410 150Q400 240 360 330M160 260Q90 330 60 430M360 330Q300 400 250 470M60 430Q150 470 250 470M250 470Q350 500 430 560M250 470Q170 550 130 640M430 560Q380 640 320 700M130 640Q220 680 320 700M130 640Q80 740 70 830M320 700Q280 800 250 880M70 830Q160 880 250 880M250 880Q350 850 430 860",
  nodes: [[70, 110], [410, 150], [360, 330], [250, 470], [130, 640], [70, 830], [430, 860], [250, 70], [160, 260], [60, 430], [430, 560], [320, 700], [250, 880]],
  sides: {
    levels: "M-60 106H560M-60 152H560M-60 280H560M-60 412H560M-60 540H560M-60 652H560M-60 774H560M-60 886H560",
    dotted: "M-60 216H560M-60 596H560",
    curves: "M54 162Q102 98 178 74M54 162Q151 181 240 140M178 74Q220 97 240 140M178 74Q252 148 356 166M240 140Q288 183 302 246M356 166Q316 197 302 246M356 166Q412 223 424 302M240 140Q138 182 80 276M80 276Q139 309 168 370M302 246Q215 287 168 370M302 246Q372 254 424 302M168 370Q201 436 266 470M302 246Q320 364 266 470M424 302Q365 425 388 560M266 470Q341 495 388 560M266 470Q174 512 124 600M168 370Q183 492 124 600M124 600Q199 696 316 730M388 560Q379 657 316 730M266 470Q249 608 316 730M124 600Q180 714 160 840M316 730Q220 760 160 840M80 276Q49 223 54 162M160 840Q68 944 54 1082M316 730Q289 884 178 994M160 840Q144 920 178 994",
    onLevels: [[302, 152], [424, 152], [370, 412], [250, 540], [110, 652], [290, 280], [370, 106], [190, 106], [64, 280], [150, 412], [420, 652], [330, 774], [190, 886]],
    onCurves: [[240, 140], [356, 166], [424, 302], [266, 470], [124, 600], [302, 246], [178, 74], [54, 162], [80, 276], [168, 370], [388, 560], [316, 730], [160, 840]],
  },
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
  sides: {
    levels: "M-300 16H1800M-300 92H1800M-300 236H1800M-300 380H1800M-300 524H1800M-300 668H1800M-300 812H1800M-300 940H1800",
    dotted: "M-300 164H1800M-300 596H1800",
    curves: "M480 30Q687 -45 900 14M480 30Q536 79 610 86M900 14Q767 96 610 86M900 14Q1017 96 1160 94M900 14Q1167 -46 1420 60M1160 94Q1295 119 1420 60M480 30Q402 121 286 150M610 86Q646 232 760 330M1160 94Q1307 111 1416 210M1420 60Q1394 134 1416 210M286 150Q335 311 282 470M760 330Q499 324 282 470M1416 210Q1449 326 1408 440M760 330Q1066 489 1408 440M760 330Q925 432 1000 610M282 470Q357 577 480 620M1408 440Q1456 568 1420 700M1000 610Q1196 722 1420 700M1000 610Q742 698 480 620M480 620Q356 669 284 780M1000 610Q945 732 830 800M480 620Q626 766 830 800M1420 700Q1456 832 1408 960M830 800Q1093 972 1408 960M284 780Q446 811 560 930M830 800Q674 822 560 930M1408 960Q1398 1012 1420 1060M284 780Q344 965 286 1150",
    onLevels: [[1418, 92], [640, 92], [1410, 236], [760, 380], [1412, 524], [500, 668], [1410, 668], [620, 940], [1412, 940], [430, 16], [1200, 92], [284, 236], [1010, 16], [284, 524], [980, 668], [284, 812], [860, 812]],
    onCurves: [[1420, 60], [610, 86], [1416, 210], [760, 330], [1408, 440], [480, 620], [1420, 700], [560, 930], [1408, 960], [480, 30], [1160, 94], [286, 150], [900, 14], [282, 470], [1000, 610], [284, 780], [830, 800]],
  },
};

/** How far a node goes to its place on each side, for lifeos.css to pick from. */
function moves([x, y]: Point, [levelX, levelY]: Point, [curveX, curveY]: Point) {
  return { "--level": `${levelX - x}px ${levelY - y}px`, "--curve": `${curveX - x}px ${curveY - y}px` } as CSSProperties;
}

function NetLayer({ id, box, glow, threads, nodes, sides, className }: Net) {
  const ref = useRef<SVGSVGElement>(null);
  useOnPress(ref);
  const half = Math.ceil(nodes.length / 2);
  return (
    <svg ref={ref} viewBox={box} preserveAspectRatio="xMidYMid slice" className={`field-net ${className}`}>
      <defs>
        <radialGradient id={`glow-${id}`}>
          <stop offset="0" stopColor="var(--glow)" className="field-stop" />
          <stop offset="1" stopColor="var(--glow)" stopOpacity="0" className="field-stop" />
        </radialGradient>
      </defs>
      <path d={threads} fill="none" stroke="var(--edge)" strokeLinecap="round" className="field-thread field-calm" />
      <g className="field-levels">
        <path d={sides.levels} fill="none" stroke="var(--edge)" className="field-thread" />
        <path d={sides.dotted} fill="none" stroke="var(--edge)" strokeDasharray="2 7" />
      </g>
      <path d={sides.curves} fill="none" stroke="var(--edge)" strokeWidth={1.1} strokeLinecap="round" className="field-thread field-curves" />
      {[nodes.slice(0, half), nodes.slice(half)].map((group, i) => (
        <g key={i} className="field-glow" style={i === 1 ? { animationDelay: "-3.5s" } : undefined}>
          {group.map(([cx, cy], at) => {
            const place = i * half + at;
            return (
              <g key={place} className="field-place" style={moves([cx, cy], sides.onLevels[place], sides.onCurves[place])}>
                <circle cx={cx} cy={cy} r={glow} fill={`url(#glow-${id})`} className="field-node" />
              </g>
            );
          })}
        </g>
      ))}
      <g fill="var(--node)">
        {nodes.map(([cx, cy], place) => <circle key={place} cx={cx} cy={cy} r={1.8} className="field-place" style={moves([cx, cy], sides.onLevels[place], sides.onCurves[place])} />)}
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

/**
 * The neural field behind the glass. It stays put while the page scrolls, and rests while the tab is hidden.
 * On a page of one side of Trading (SideLook) the same nodes glide to that side's places, and its lines and colours take over.
 */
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
      <span className="field-bands" />
      <span className="field-pools" />
      <NetLayer {...PHONE} />
      <NetLayer {...DESKTOP} />
    </div>
  );
}
