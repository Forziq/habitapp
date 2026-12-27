"use client";

import { Undo2 } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/Button";
import { FieldError } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { useOpenKey } from "@/components/useSheetDialog";
import { at, DRAW_COLOUR_NAMES, DRAW_COLOURS, DRAW_EDGE, DRAW_TOOLS, finished, MOST_SHAPES, shapePath, strokeWidth, type Drawing, type DrawColour, type DrawTool, type Point, type Shape } from "@/lib/drawing";
import { capitalise } from "@/lib/dates";
import { saveDrawing } from "@/server/actions/trading";
import type { Screenshot } from "@/server/services/trading-shared";

/** The shapes over a picture, wherever the picture ends up in its box: whole (meet) or cut to fill it (slice). */
function Marks({ drawing, width, height, cut }: { drawing: Drawing; width: number; height: number; cut?: boolean }) {
  const stroke = strokeWidth(width);
  return (
    <svg aria-hidden viewBox={`0 0 ${width} ${height}`} preserveAspectRatio={`xMidYMid ${cut ? "slice" : "meet"}`} fill="none" strokeLinecap="round" strokeLinejoin="round" className="pointer-events-none absolute inset-0 size-full">
      {drawing.map((shape, i) => {
        const path = shapePath(shape, width, height);
        return (
          <g key={i}>
            <path d={path} stroke={DRAW_EDGE.colour} strokeOpacity={DRAW_EDGE.opacity} strokeWidth={stroke * DRAW_EDGE.times} />
            <path d={path} stroke={DRAW_COLOURS[shape.colour]} strokeWidth={stroke} />
          </g>
        );
      })}
    </svg>
  );
}

/** A screenshot with what he drew on it. full: the whole picture at its larger size; otherwise a thumbnail that fills its box. */
export function Shown({ shot, full, alt, className }: { shot: Screenshot; full?: boolean; alt: string; className: string }) {
  return (
    <span className="relative block">
      {/* Signed links change every few minutes, so next/image can't cache them. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={full ? shot.full : shot.thumb} alt={alt && shot.drawing ? `${alt}, with your drawing` : alt} width={shot.width} height={shot.height} loading="lazy" className={`block ${full ? "object-contain" : "object-cover"} ${className}`} />
      {shot.drawing && <Marks drawing={shot.drawing} width={shot.width} height={shot.height} cut={!full} />}
    </span>
  );
}

export function DrawSheet({ open, onClose, shot }: { open: boolean; onClose: () => void; shot: Screenshot }) {
  return <Draw key={useOpenKey(open)} open={open} onClose={onClose} shot={shot} />;
}

function Draw({ open, onClose, shot }: { open: boolean; onClose: () => void; shot: Screenshot }) {
  const toast = useToast();
  const [shapes, setShapes] = useState<Drawing>(shot.drawing ?? []);
  const [tool, setTool] = useState<DrawTool>("pen");
  const [colour, setColour] = useState<DrawColour>("yellow");
  /** Being drawn now. */
  const [live, setLive] = useState<Shape | null>(null);
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const finger = useRef<number | null>(null);
  const changed = shapes !== shot.drawing && !(shapes.length === 0 && !shot.drawing);
  const full = shapes.length >= MOST_SHAPES;

  function pointOf(event: React.PointerEvent): Point {
    const box = event.currentTarget.getBoundingClientRect();
    return at((event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height);
  }

  function move(event: React.PointerEvent) {
    if (finger.current !== event.pointerId) return;
    const next = pointOf(event);
    setLive((shape) => shape && { ...shape, points: shape.tool === "pen" ? [...shape.points, next] : [shape.points[0], next] });
  }

  function end(event: React.PointerEvent) {
    if (finger.current !== event.pointerId) return;
    finger.current = null;
    const shape = live && finished(live);
    setLive(null);
    if (shape) setShapes((all) => [...all, shape]);
  }

  async function save() {
    if (saving) return;
    setError(undefined);
    setSaving(true);
    const result = await saveDrawing(shot.id, shapes).catch(() => ({ ok: false as const, error: "Couldn’t save it. Check your connection." }));
    setSaving(false);
    if (!result.ok) return setError(result.error);
    toast(shapes.length > 0 ? "Drawing saved" : "Drawing taken off");
    onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      locked={changed}
      title="Draw on the screenshot"
      detent="large"
      wide
      primaryAction={{ label: saving ? "Saving…" : "Save", working: saving, disabled: !changed, onClick: () => void save() }}
      secondaryAction={{ label: "Cancel", onClick: onClose }}
    >
      <div className="flex flex-col gap-4">
        {error && <FieldError>{error}</FieldError>}
        <div
          data-testid="canvas"
          // As wide as the sheet, or as tall as leaves room for the tools: the marks are measured on exactly this box.
          style={{ aspectRatio: `${shot.width} / ${shot.height}`, width: `min(100%, calc(var(--canvas) * ${shot.width / shot.height}))` }}
          className={`relative mx-auto touch-none [--canvas:44dvh] desk:[--canvas:36dvh] select-none overflow-hidden rounded-field ${full ? "" : "cursor-crosshair"}`}
          onPointerDown={(event) => {
            if (full || finger.current !== null || event.button !== 0) return;
            finger.current = event.pointerId;
            event.currentTarget.setPointerCapture(event.pointerId);
            const start = pointOf(event);
            setLive({ tool, colour, points: [start, start] });
          }}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={() => {
            finger.current = null;
            setLive(null);
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={shot.full} alt="The screenshot to draw on" draggable={false} className="block size-full" />
          <Marks drawing={live ? [...shapes, live] : shapes} width={shot.width} height={shot.height} />
        </div>
        <SegmentedControl name="draw-tool" legend="Tool" hideLegend options={DRAW_TOOLS.map((value) => ({ value, label: capitalise(value) }))} value={tool} onChange={setTool} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Colours value={colour} onChange={setColour} />
          <div className="flex">
            <Button variant="ghost" size="small" disabled={shapes.length === 0} onClick={() => setShapes(shapes.slice(0, -1))}><Undo2 aria-hidden strokeWidth={1.8} className="size-4.5" />Undo</Button>
            <Button variant="ghost" size="small" disabled={shapes.length === 0} onClick={() => setShapes([])} className="-mr-3">Clear</Button>
          </div>
        </div>
        {full && <p className="text-small text-ink-2"><span className="mono">{MOST_SHAPES}</span> marks is the most for one picture</p>}
      </div>
    </Sheet>
  );
}

function Colours({ value, onChange }: { value: DrawColour; onChange: (colour: DrawColour) => void }) {
  return (
    <fieldset className="-ml-1">
      <legend className="sr-only">Colour</legend>
      <div className="flex">
        {DRAW_COLOUR_NAMES.map((name) => (
          <label key={name} title={capitalise(name)} className="grid size-11 cursor-pointer place-items-center rounded-full has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent">
            <input type="radio" name="draw-colour" aria-label={capitalise(name)} checked={name === value} onChange={() => onChange(name)} className="sr-only" />
            <span aria-hidden className={`grid size-8 place-items-center rounded-full border-2 ${name === value ? "border-accent" : "border-transparent"}`}>
              <span className="size-5.5 rounded-full border border-ink-3" style={{ background: DRAW_COLOURS[name] }} />
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
