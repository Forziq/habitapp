"use client";

import { CircleAlert } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Field } from "@/components/Field";
import { Sheet } from "@/components/Sheet";
import { accentShades, hueOf, isColour, statusClash, wheelColour, type AccentShade, type AccentSlot } from "@/lib/accent";

const FORM_ID = "accent-form";
const START = "#1aa3c4";

type Props = { open: boolean; slot?: AccentSlot; onClose: () => void; onKeep: (slot: AccentSlot) => void; onRemove: () => void };

/** A colour of his own: he picks a hue, the app makes the two shades and says how well each one reads. */
export function AccentSheet({ open, slot, onClose, onKeep, onRemove }: Props) {
  const [code, setCode] = useState(slot?.colour ?? START);
  const [name, setName] = useState(slot?.name ?? "");
  // The wheel and the preview stay with the last whole code while another is typed.
  const [colour, setColour] = useState(code);
  const { light, dark } = accentShades(colour);
  const clash = statusClash(colour);
  const wrong = !isColour(code);

  function pick(next: string) {
    setCode(next);
    if (isColour(next)) setColour(next.toLowerCase());
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Your own accent"
      primaryAction={{ label: "Use it", form: FORM_ID, disabled: wrong }}
      secondaryAction={slot ? { label: "Remove", onClick: onRemove } : undefined}
    >
      <form
        id={FORM_ID}
        onSubmit={(event) => {
          event.preventDefault();
          if (!wrong) onKeep({ colour, name: name.trim() });
        }}
        className="flex flex-col gap-4"
      >
        <Wheel colour={colour} onPick={pick} />
        <div className="grid grid-cols-2 gap-3">
          <Field id="accent-code" label="Colour code" figure required maxLength={7} autoComplete="off" autoCapitalize="none" spellCheck={false} value={code} onChange={(e) => pick(e.target.value)} error={wrong && code.length >= 7 ? "Use a code like #1aa3c4" : undefined} />
          <Field id="accent-name" label="Name" required maxLength={20} autoComplete="off" placeholder="Lagoon" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Preview name="Light" look="look-light" shade={light} />
          <Preview name="Dark" look="look-dark" shade={dark} />
        </div>
        {clash && (
          <p role="status" className="flex items-center gap-2 text-sm text-warn">
            <CircleAlert aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0" />
            {clash}
          </p>
        )}
        <p className="text-small text-ink-2">You choose the hue. The app sets a darker and a lighter shade so text always reads.</p>
      </form>
    </Sheet>
  );
}

function Preview({ name, look, shade }: { name: string; look: string; shade: AccentShade }) {
  return (
    <div className={`${look} flex flex-col gap-2.5 rounded-row border border-line p-3`}>
      <span className="flex items-baseline justify-between text-sm">
        {name}
        <span className="mono" aria-label={`contrast ${shade.contrast.toFixed(1)} to 1`}>{shade.contrast.toFixed(1)}:1</span>
      </span>
      <span aria-hidden className="grid h-11 place-items-center rounded-field font-medium" style={{ backgroundColor: shade.accent, color: shade.on }}>Button</span>
    </div>
  );
}

const STEP = 5;

/** Hue goes round it and gets paler towards the middle. Arrow keys move along both. */
function Wheel({ colour, onPick }: { colour: string; onPick: (colour: string) => void }) {
  const wheel = useRef<HTMLDivElement>(null);
  const { hue, saturation } = hueOf(colour);
  const angle = (hue * Math.PI) / 180;

  function pickAt(event: PointerEvent) {
    const box = wheel.current!.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width - 0.5;
    const y = 0.5 - (event.clientY - box.top) / box.height;
    const degrees = (Math.atan2(y, x) * 180) / Math.PI;
    onPick(wheelColour((degrees + 360) % 360, Math.min(1, Math.hypot(x, y) * 2)));
  }

  function onKeyDown(event: KeyboardEvent) {
    const move = { ArrowRight: [STEP, 0], ArrowLeft: [-STEP, 0], ArrowUp: [0, 0.05], ArrowDown: [0, -0.05] }[event.key];
    if (!move) return;
    event.preventDefault();
    onPick(wheelColour((hue + move[0] + 360) % 360, Math.min(1, Math.max(0.05, saturation + move[1]))));
  }

  return (
    <div
      ref={wheel}
      role="slider"
      tabIndex={0}
      aria-label="Hue"
      aria-valuemin={0}
      aria-valuemax={360}
      aria-valuenow={Math.round(hue)}
      aria-valuetext={`${Math.round(hue)} degrees, ${Math.round(saturation * 100)}% strong`}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        pickAt(event);
      }}
      onPointerMove={(event) => event.buttons > 0 && pickAt(event)}
      className="colour-wheel relative mx-auto size-56 cursor-crosshair touch-none rounded-full"
    >
      <span
        aria-hidden
        className="absolute size-8 -translate-1/2 rounded-full border-4 border-surface shadow-menu"
        style={{ left: `${50 + 50 * saturation * Math.cos(angle)}%`, top: `${50 - 50 * saturation * Math.sin(angle)}%`, backgroundColor: colour }}
      />
    </div>
  );
}
