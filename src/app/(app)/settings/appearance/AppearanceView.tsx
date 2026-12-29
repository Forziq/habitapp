"use client";

import { Pencil, Plus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Badge } from "@/components/Badge";
import { Card } from "@/components/Card";
import { Section } from "@/components/Section";
import { SegmentedControl } from "@/components/SegmentedControl";
import { pressField } from "@/components/shell/press";
import { useOpenKey } from "@/components/useSheetDialog";
import { ACCENT_PALETTE, ACCENT_SLOTS, DEFAULT_ACCENT, accentShades, type AccentSlot } from "@/lib/accent";
import type { AppSettings } from "@/server/services/settings";
import type { TasteLine } from "@/server/services/media-pages";
import { useSettings } from "../useSettings";
import { AccentSheet } from "./AccentSheet";
import { Taste } from "./Taste";

/** Theme, dark style, accent and motion. Everything applies at once, with a preview under the swatches. */
export function AppearanceView({ settings, taste }: { settings: AppSettings; taste: TasteLine[] }) {
  const { current, save } = useSettings(settings);
  /** The slot being filled or changed; its index is where it goes. */
  const [editing, setEditing] = useState<number | null>(null);
  const wheelKey = useOpenKey(editing !== null);
  const accent = current.accent.toLowerCase();
  const slots = current.accentSlots;

  function change(patch: Partial<AppSettings>) {
    pressField();
    save(patch);
  }

  function keep(index: number, slot: AccentSlot) {
    setEditing(null);
    change({ accent: slot.colour, accentSlots: slots.toSpliced(index, 1, slot) });
  }

  function remove(index: number) {
    setEditing(null);
    const gone = slots[index].colour.toLowerCase() === accent;
    save({ accentSlots: slots.toSpliced(index, 1), ...(gone && { accent: DEFAULT_ACCENT }) });
  }

  return (
    <div className="flex flex-col gap-6 desk:grid desk:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] desk:items-start">
      <Card as="section" aria-label="Theme" className="flex flex-col gap-3 p-5 desk:p-6">
        <h2 className="eyebrow">Theme</h2>
        <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-2.5">
          <Picture label="Device" name="Match device" checked={current.theme === "system"} onPick={() => change({ theme: "system" })}>
            <span className="flex size-full">
              <span className="look-light w-1/2 overflow-hidden"><span className="block h-full w-[200%]"><Page /></span></span>
              <span className="look-dark w-1/2 overflow-hidden"><span className="-ml-[100%] block h-full w-[200%]"><Page /></span></span>
            </span>
          </Picture>
          <Picture label="Light" checked={current.theme === "light"} onPick={() => change({ theme: "light" })}><span className="look-light block size-full"><Page /></span></Picture>
          <Picture label="Dark" checked={current.theme === "dark"} onPick={() => change({ theme: "dark" })}><span className="look-dark block size-full"><Page /></span></Picture>
        </div>
        {current.theme !== "light" && (
          <>
            <h2 className="eyebrow mt-1.5">Dark style</h2>
            <div role="radiogroup" aria-label="Dark style" className="grid grid-cols-2 gap-2.5">
              <Picture label="Graphite" checked={current.darkStyle === "graphite"} onPick={() => change({ darkStyle: "graphite" })}><span className="look-dark block size-full"><Page /></span></Picture>
              <Picture label="True black" checked={current.darkStyle === "black"} onPick={() => change({ darkStyle: "black" })}><span className="look-black block size-full"><Page /></span></Picture>
            </div>
          </>
        )}
      </Card>

      <div className="flex min-w-0 flex-col gap-6">
        <Section label="Accent">
          <Card className="flex flex-col gap-3 p-5 desk:p-6">
            <div role="radiogroup" aria-label="Accent colour" className="grid grid-cols-5 gap-2">
              {ACCENT_PALETTE.map(({ name, light }) => <Swatch key={name} name={name} colour={light} checked={accent === light} onPick={() => change({ accent: light })} />)}
            </div>
            <h3 className="text-field-label mt-1">Your own</h3>
            <div className="grid grid-cols-4 gap-2">
              {Array.from({ length: ACCENT_SLOTS }, (_, index) => {
                const slot = slots[index];
                if (!slot) {
                  // Slots fill from the left, so only the next empty one opens the wheel.
                  const next = index === slots.length;
                  return (
                    <button key={index} type="button" aria-label={next ? "Empty, add your own colour" : "Empty"} disabled={!next} onClick={() => setEditing(index)} className={`${SWATCH} row hover:border-accent disabled:opacity-55`}>
                      <span className="grid size-9 place-items-center rounded-full border border-dashed border-ink-3"><Plus aria-hidden strokeWidth={1.8} className="size-4" /></span>
                      Empty
                    </button>
                  );
                }
                const checked = accent === slot.colour.toLowerCase();
                // Tapping the one in use opens it again.
                return <Swatch key={index} name={slot.name} colour={slot.colour} checked={checked} onPick={() => (checked ? setEditing(index) : change({ accent: slot.colour }))} edits />;
              })}
            </div>
            {/* A picture of the accent, not something to use. */}
            <div inert className="row flex min-h-18 items-center justify-between rounded-row px-5">
              <span className="relative ml-4 h-9 w-0.5 bg-accent"><span className="absolute -bottom-1 -left-[5px] size-3 rounded-full border-2 border-accent bg-surface ring-4 ring-accent-soft" /></span>
              <Badge tone="accent">Best now</Badge>
              <span className="rounded-field bg-accent px-3.5 py-2.5 text-sm font-medium text-on-accent">Button</span>
            </div>
          </Card>
        </Section>

        <Section label="Motion">
          <Card className="flex flex-col gap-3 p-5 desk:p-6">
            <SegmentedControl name="motion" legend="Motion" hideLegend options={[{ value: "full", label: "Full" }, { value: "calm", label: "Calm" }]} value={current.motion} onChange={(motion) => save({ motion })} />
            <p className="text-small text-ink-2">Calm stops the drifting background. Rings and reactions stay. Reduce Motion on the device always wins.</p>
            <SegmentedControl name="page-motion" legend="Between pages" options={[{ value: "glide", label: "Glide" }, { value: "depth", label: "Depth" }]} value={current.pageMotion} onChange={(pageMotion) => save({ pageMotion })} className="mt-2" />
            <p className="text-small text-ink-2">{current.motion === "calm" ? "With Calm, pages only fade." : current.pageMotion === "glide" ? "Pages slide the way you move in the menu." : "The old page sinks back as the new one settles."}</p>
          </Card>
        </Section>

        {taste.length > 0 && <Taste lines={taste} />}
      </div>

      <AccentSheet key={wheelKey} open={editing !== null} slot={editing === null ? undefined : slots[editing]} onClose={() => setEditing(null)} onKeep={(slot) => editing !== null && keep(editing, slot)} onRemove={() => editing !== null && remove(editing)} />
    </div>
  );
}

const SWATCH = "flex min-h-20 min-w-0 flex-col items-center justify-center gap-2 rounded-row px-0.5 py-2.5 text-[0.6875rem] font-medium transition-colors duration-fast";
const chosen = (checked: boolean) => (checked ? "border border-accent bg-row inset-ring inset-ring-accent" : "row hover:border-accent");

/** A colour as its two halves: the light shade and the dark one. */
function Swatch({ name, colour, checked, onPick, edits }: { name: string; colour: string; checked: boolean; onPick: () => void; edits?: boolean }) {
  const { light, dark } = accentShades(colour);
  return (
    <button type="button" role={edits ? undefined : "radio"} aria-checked={edits ? undefined : checked} aria-pressed={edits ? checked : undefined} aria-label={edits && checked ? `${name}, in use. Change it` : name} onClick={onPick} className={`${SWATCH} ${chosen(checked)}`}>
      <span aria-hidden className="grid size-9 place-items-center rounded-full" style={{ background: `linear-gradient(135deg, ${light.accent} 50%, ${dark.accent} 50%)` }}>
        {edits && checked && <span className="grid size-5 place-items-center rounded-full bg-surface"><Pencil strokeWidth={2} className="size-3" /></span>}
      </span>
      <span className="max-w-full truncate">{name}</span>
    </button>
  );
}

function Picture({ label, name = label, checked, onPick, children }: { label: string; name?: string; checked: boolean; onPick: () => void; children: ReactNode }) {
  return (
    <button type="button" role="radio" aria-checked={checked} aria-label={name} onClick={onPick} className={`flex flex-col gap-2 rounded-row p-2.5 text-left text-sm font-medium transition-colors duration-fast ${chosen(checked)}`}>
      <span aria-hidden className="block h-16 w-full overflow-hidden rounded-lg border border-line">{children}</span>
      {label}
    </button>
  );
}

/** A page in miniature: a title and a panel. */
function Page() {
  return (
    <span className="flex h-full flex-col gap-1.5 p-2">
      <span className="h-1.5 w-1/2 rounded-full bg-ink" />
      <span className="flex-1 rounded-md bg-surface" />
    </span>
  );
}
