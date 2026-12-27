import { useId } from "react";
import { NOTE_PICTURES } from "@/lib/perfume-pictures";
import { noteLook, type NoteRef } from "@/lib/perfume-notes";
import { phaseColours } from "@/lib/perfume-colours";
import { box, FOOT, PLAIN, SHAPES, VIAL, type BottleData, type BottleLook } from "@/lib/perfume-shapes";
import { PHASES, type Shelf } from "@/lib/perfumes";
import "./perfumes.css";

/** A note's picture, in the text colour. Its name is always beside it. */
export function NotePicture({ note, className = "size-6" }: { note: NoteRef; className?: string }) {
  return <svg aria-hidden viewBox="0 0 24 24" className={`note-picture shrink-0 ${className}`} dangerouslySetInnerHTML={{ __html: NOTE_PICTURES[noteLook(note).picture] }} />;
}

/** The same inside another drawing. */
const PictureAt = ({ note, x, y, size }: { note: NoteRef; x: number; y: number; size: number }) => (
  <svg className="note-picture" x={x} y={y} width={size} height={size} viewBox="0 0 24 24" dangerouslySetInnerHTML={{ __html: NOTE_PICTURES[noteLook(note).picture] }} />
);

type Stop = readonly [colour: string, at: number, opacity?: number];
const Stops = ({ list }: { list: readonly Stop[] }) => list.map(([colour, at, opacity = 1], i) => <stop key={i} offset={at} stopColor={colour} stopOpacity={opacity} />);

const VIAL_LIGHT = "M78 110v26";
/** The small original stands in front, to the left, on the same shelf. */
const BESIDE = { x: -7, y: 82.5, width: 42, height: 66.4 };

type Props = {
  bottle: BottleData;
  /** Full: he has it. With a tester in front: tried. Empty: used up. Faint and dashed: to try. Left out: just the bottle. */
  shelf?: Shelf;
  /** An Essence Vault one has its original beside it, small. */
  beside?: BottleData | null;
  /** On its own page: the liquid settles once, and its layers can light up. */
  big?: boolean;
  /** Clear, with its notes in layers. */
  inside?: boolean;
  className?: string;
};

/** A perfume's bottle in the real one's colours. Its name and shelf are always written beside it, so it says nothing itself. */
export function Bottle({ bottle, shelf, beside, big = false, inside = false, className = "" }: Props) {
  // In an SVG's url(#…) the marks React puts around its ids aren't safe everywhere.
  const id = useId().replace(/[^\w-]/g, "");
  return (
    <svg aria-hidden viewBox="0 0 100 158" className={`bottle block h-auto shrink-0 overflow-visible ${className}`}>
      <Drawn id={id} bottle={bottle} shelf={shelf} big={big} inside={inside} />
      {beside && !inside && (
        <svg {...BESIDE} viewBox="0 0 100 158" overflow="visible">
          <Drawn id={`${id}o`} bottle={beside} />
        </svg>
      )}
    </svg>
  );
}

function Drawn({ id, bottle: { shape: name, look, notes }, shelf, big = false, inside = false }: Omit<Props, "beside" | "className"> & { id: string }) {
  const shape = SHAPES[name];
  const lead = notes.heart.at(0) ?? notes.top.at(0) ?? notes.base.at(0);
  const outlined = !inside && (shelf === "try" || (shelf !== undefined && !look && !lead));
  if (outlined) {
    const [, labelY, , labelHeight] = shape.label;
    return (
      <>
        {look && <g opacity={0.42}><Drawn id={`${id}f`} bottle={{ shape: name, look, notes }} /></g>}
        <g className="bottle-outline">{[shape.body, ...shape.cap].map((d) => <path key={d} d={d} />)}</g>
        {lead && !look && <g className="bottle-quiet"><PictureAt note={lead} x={38} y={labelY + labelHeight / 2 - 12} size={24} /></g>}
      </>
    );
  }

  const layered = inside || !look;
  const drawn: BottleLook = layered ? { ...PLAIN, label: look?.label ? { ...look.label, fill: "#ffffff", ink: "#1b2233" } : null } : look;
  const { glass, see, cut, liquid, cap, label, stripes } = drawn;
  const [top, heart, base] = phaseColours(notes);
  const empty = !inside && shelf === "owned";
  const height = FOOT - shape.top;
  const level = empty ? 136 : shape.top + height * 0.14;
  const layer = (FOOT - level) / PHASES.length;
  const wave = `M-60 ${level}q20 -4 40 0t40 0 40 0 40 0 40 0`;
  const glow = layered ? base : liquid;
  const twoTone = !layered && cut !== null;
  const glassOpacity = empty ? 0.3 : twoTone ? 1 : 1 - see * 0.82;
  const vertical = { x1: 0, x2: 0, y2: FOOT, gradientUnits: "userSpaceOnUse" } as const;
  const url = (part: string) => `url(#${id}${part})`;

  return (
    <>
      <defs>
        <linearGradient id={`${id}l`} {...vertical} y1={level}>
          <Stops list={layered ? [[top, 0], [top, 0.26], [heart, 0.42], [heart, 0.6], [base, 0.76], [base, 1]] : [[liquid, 0], [liquid, 1]]} />
        </linearGradient>
        <linearGradient id={`${id}g`} {...vertical} y1={shape.top}>
          <Stops list={twoTone ? [[glass[0], 0, 0.72], [glass[0], cut, 0.72], [glass[1], cut], [glass[1], 1]] : [[glass[0], 0], [glass[1], 1]]} />
        </linearGradient>
        <linearGradient id={`${id}c`}><Stops list={[[cap[0], 0], [cap[1], 0.28], [cap[0], 0.62], [cap[0], 1]]} /></linearGradient>
        <linearGradient id={`${id}v`}><Stops list={[["#fff", 0, 0.3], ["#fff", 0.22, 0.04], ["#000", 0.7, 0], ["#000", 1, 0.28]]} /></linearGradient>
        <linearGradient id={`${id}h`} x2="0" y2="1"><Stops list={[["#fff", 0, 0], ["#fff", 0.5], ["#fff", 1, 0]]} /></linearGradient>
        <radialGradient id={`${id}s`}><Stops list={[[glow, 0, empty ? 0.15 : 0.62], [glow, 1, 0]]} /></radialGradient>
        <clipPath id={`${id}i`}><path d={shape.body} transform={`translate(50 ${FOOT - height / 2}) scale(.91 .94) translate(-50 ${height / 2 - FOOT})`} /></clipPath>
        <clipPath id={`${id}b`}><path d={shape.body} /></clipPath>
      </defs>
      <ellipse cx={50} cy={145} rx={49} ry={10} fill={url("s")} />
      {shape.cap.map((d) => <path key={d} d={d} fill={url("c")} opacity={empty ? 0.75 : undefined} className="bottle-rim" />)}
      {(layered || see > 0.5) && <path d={shape.body} className="bottle-back" />}
      {(see > 0.02 || empty) && !twoTone && (
        <g clipPath={url("i")} opacity={empty ? 1 : Math.min(1, 0.25 + see)}>
          <g className={big ? "bottle-slosh" : undefined}>
            <path fill={url("l")} d={`${wave}V152H-60Z`} />
            <path d={wave} fill="none" stroke="#fff" strokeOpacity={0.6} />
          </g>
          {big && layered && !empty && PHASES.map((phase, i) => <rect key={phase} className="bottle-layer" data-phase={phase} x={0} y={level + layer * i + (i ? 0 : 4)} width={100} height={layer - (i ? 0 : 4)} fill={url("h")} />)}
        </g>
      )}
      <path d={shape.body} fill={url("g")} fillOpacity={glassOpacity} />
      {stripes && <Stripes colour={stripes} from={shape.stripes?.[0] ?? shape.top + height * 0.2} to={shape.stripes?.[1] ?? FOOT - height * 0.12} clip={url("b")} faded={empty} />}
      {shape.lines && <path d={shape.lines} className="bottle-cut" clipPath={name === "column" ? undefined : url("b")} />}
      <path d={shape.body} fill={url("v")} className="bottle-rim" />
      {label ? <Label label={label} place={shape.label} faded={empty} /> : lead && layered && <LeadNote note={lead} place={shape.label} />}
      {shelf === "tried" && !inside && (
        <g>
          <path d={VIAL.body} className="vial-glass" />
          <path d={VIAL.liquid} fill={layered ? heart : liquid} />
          <path d={VIAL.cap} className="vial-cap" />
          <path d={VIAL_LIGHT} stroke="#fff" strokeOpacity={0.55} strokeWidth={1.4} strokeLinecap="round" />
        </g>
      )}
    </>
  );
}

const STRIPE = { every: 5.6, thick: 2.6 };

/** Around the glass, so they sag a little in the middle. */
function Stripes({ colour, from, to, clip, faded }: { colour: string; from: number; to: number; clip: string; faded: boolean }) {
  const count = Math.floor((to - from) / STRIPE.every) + 1;
  const d = Array.from({ length: count }, (_, i) => `M0 ${(from + i * STRIPE.every).toFixed(1)}q50 5 100 0`).join("");
  return <g clipPath={clip}><path d={d} fill="none" stroke={colour} strokeWidth={STRIPE.thick} opacity={faded ? 0.5 : 0.92} /></g>;
}

type Place = (typeof SHAPES)[keyof typeof SHAPES]["label"];

/** Plain lines stand for the words: no brand's name or logo is drawn. Essence Vault's number is. */
function Label({ label, place: [x, y, width, height], faded }: { label: NonNullable<BottleLook["label"]>; place: Place; faded: boolean }) {
  const lines: [width: number, at: number, height: number][] = label.mark || label.small ? [] : height >= 20 ? [[0.5, 0.3, 1.8], [0.62, 0.5, 2.4], [0.34, 0.72, 1.4]] : [[0.6, 0.5, 1.8]];
  const frame = (inset: number, strokeWidth: number) => <rect x={x + inset} y={y + inset} width={width - inset * 2} height={height - inset * 2} fill="none" stroke={label.ink} strokeWidth={strokeWidth} />;
  return (
    <g opacity={faded ? 0.6 : 1}>
      {label.fill && <rect x={x} y={y} width={width} height={height} rx={label.band ? 0 : 1.2} fill={label.fill} />}
      {label.frame && frame(2.5, label.double ? 1.1 : 0.6)}
      {label.double && frame(4.8, 0.5)}
      {lines.map(([share, at, thick]) => <rect key={at} x={50 - (width * share) / 2} y={y + height * at - thick / 2} width={width * share} height={thick} rx={thick / 2} fill={label.ink} />)}
      {label.mark && <text x={50} y={y + height / 2 + 3} textAnchor="middle" fontSize={9} fill={label.ink} className="font-mono">{label.mark}</text>}
      {label.small && <text x={50} y={y + height - 12} textAnchor="middle" fontSize={3.7} letterSpacing={0.5} fill={label.ink}>{label.small}</text>}
    </g>
  );
}

function LeadNote({ note, place: [, y, , height] }: { note: NoteRef; place: Place }) {
  const middle = y + height / 2;
  return (
    <g className="bottle-note">
      <path d={box(36, middle - 14, 28, 28, 4)} />
      <PictureAt note={note} x={41} y={middle - 9} size={18} />
    </g>
  );
}
