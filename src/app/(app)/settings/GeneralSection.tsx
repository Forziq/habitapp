"use client";

import { Check, Plus } from "lucide-react";
import { startTransition, useOptimistic } from "react";
import { Button } from "@/components/Button";
import { Card, SectionLabel } from "@/components/Card";
import { DayBar } from "@/components/DayBar";
import { fieldClass } from "@/components/Field";
import { Ring } from "@/components/Ring";
import { SegmentedControl } from "@/components/SegmentedControl";
import { useToast } from "@/components/Toast";
import { ACCENT_PALETTE, accentStyle } from "@/lib/accent";
import { updateSettings } from "@/server/actions/settings";
import type { AppSettings } from "@/server/services/settings";
import { ControlRow, Row, Section } from "./ui";

const DAY_NOTE = "Ticks before this time count for the day before.";

/** Applies the look at once: the same attributes and variables the server renders. */
function applyLook({ theme, darkStyle, motion, accent }: AppSettings) {
  const { dataset } = document.documentElement;
  dataset.theme = theme;
  dataset.dark = darkStyle;
  dataset.motion = motion;
  const style = document.getElementById("accent-style");
  if (style) style.textContent = accentStyle(accent);
}

export function GeneralSection({ settings }: { settings: AppSettings }) {
  const toast = useToast();
  const [current, patch] = useOptimistic(settings, (state, change: Partial<AppSettings>) => ({ ...state, ...change }));

  function save(change: Partial<AppSettings>) {
    startTransition(async () => {
      patch(change);
      applyLook({ ...current, ...change });
      const result = await updateSettings(change);
      if (!result.ok) {
        applyLook(settings);
        toast(result.error, { tone: "error" });
      }
    });
  }

  const accent = current.accent.toLowerCase();
  const custom = !ACCENT_PALETTE.some(({ light }) => light === accent);
  const swatch = "flex size-11 items-center justify-center rounded-full";
  const chosen = "outline-2 outline-offset-2 outline-ink";

  return (
    <div className="space-y-5">
      <Section title="Day" note={<span className="desk:hidden">{DAY_NOTE}</span>}>
        <Row className="justify-between">
          <label htmlFor="day-end">
            Day ends at
            <span className="text-small block text-ink-2 max-desk:hidden">{DAY_NOTE}</span>
          </label>
          <select
            id="day-end"
            value={current.dayEndHour}
            onChange={(e) => save({ dayEndHour: Number(e.target.value) })}
            className={`${fieldClass} mono w-24! shrink-0 appearance-none px-0! text-center [text-align-last:center]`}
          >
            {[0, 1, 2, 3, 4, 5, 6].map((h) => (
              <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>
            ))}
          </select>
        </Row>
        <Row className="justify-between">
          <label htmlFor="trading-open">
            New York usually opens at
            <span className="text-small block text-ink-2">Shown on Today once you use the trading journal. Weeks when only one side has changed its clocks are worked out for you.</span>
          </label>
          <input
            id="trading-open"
            type="time"
            value={current.tradingOpenTime}
            onChange={(e) => e.target.value && save({ tradingOpenTime: e.target.value })}
            className={`${fieldClass} mono w-24! shrink-0 appearance-none px-0! text-center [&::-webkit-calendar-picker-indicator]:hidden`}
          />
        </Row>
      </Section>

      <Section
        title="Appearance"
        note={<span className="desk:hidden">Calm keeps counting, charts, the timer and Today’s reactions to a press, and drops the rest. Saved to your account, so your phone and laptop agree. Reduce Motion on the device always wins.</span>}
      >
        <ControlRow label="Theme">
          <SegmentedControl
            name="theme"
            legend="Theme"
            hideLegend
            options={[{ value: "system", label: "Match device" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]}
            value={current.theme}
            onChange={(theme) => save({ theme })}
            className="desk:w-85"
          />
        </ControlRow>
        {current.theme !== "light" && (
          <ControlRow label="Dark style" note="True black turns the page pure black, for OLED screens.">
            <SegmentedControl
              name="dark-style"
              legend="Dark style"
              hideLegend
              options={[{ value: "graphite", label: "Graphite" }, { value: "black", label: "True black" }]}
              value={current.darkStyle}
              onChange={(darkStyle) => save({ darkStyle })}
              className="desk:w-55"
            />
          </ControlRow>
        )}
        <ControlRow label="Accent">
          <div role="radiogroup" aria-label="Accent colour" className="flex flex-wrap gap-2">
            {ACCENT_PALETTE.map(({ name, light, dark }) => (
              <button
                key={name}
                type="button"
                role="radio"
                aria-checked={accent === light}
                aria-label={name}
                title={name}
                onClick={() => save({ accent: light })}
                // The swatch shows the shade that's in use in the current appearance.
                style={{ backgroundColor: `light-dark(${light}, ${dark})`, color: "light-dark(#ffffff, #0b0f11)" }}
                className={`${swatch} ${accent === light ? chosen : ""}`}
              >
                {accent === light && <Check aria-hidden strokeWidth={2.5} className="size-5" />}
              </button>
            ))}
            <label
              title="Custom colour"
              style={custom ? { backgroundColor: current.accent, color: "#ffffff" } : undefined}
              className={`${swatch} relative cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent ${custom ? chosen : "bg-raised"}`}
            >
              {custom ? <Check aria-hidden strokeWidth={2.5} className="size-5 drop-shadow" /> : <Plus aria-hidden strokeWidth={1.75} className="size-5" />}
              <input
                type="color"
                aria-label={custom ? "Custom colour, selected" : "Custom colour"}
                value={current.accent}
                onChange={(e) => save({ accent: e.target.value })}
                className="absolute inset-0 size-full cursor-pointer opacity-0"
              />
            </label>
          </div>
        </ControlRow>
        <ControlRow label="Motion" note="Full: cards rise, rings draw, Today’s background drifts. Calm: counting, charts, the timer and Today’s reactions to a press. Your device's Reduce Motion always wins.">
          <SegmentedControl
            name="motion"
            legend="Motion"
            hideLegend
            options={[{ value: "full", label: "Full" }, { value: "calm", label: "Calm" }]}
            value={current.motion}
            onChange={(motion) => save({ motion })}
            className="desk:w-55"
          />
        </ControlRow>
        <ControlRow label="Week starts on">
          <SegmentedControl
            name="week-start"
            legend="Week starts on"
            hideLegend
            options={[{ value: "monday", label: "Monday" }, { value: "sunday", label: "Sunday" }]}
            value={current.weekStart}
            onChange={(weekStart) => save({ weekStart })}
            className="desk:w-55"
          />
        </ControlRow>
      </Section>

      <section aria-label="Preview" className="space-y-1.5 max-desk:hidden">
        <SectionLabel>Preview</SectionLabel>
        {/* A picture of the look, not something to use. */}
        <Card className="pointer-events-none px-4 py-3.5">
          <div inert className="flex items-center gap-6">
            <div>
              <p className="text-label text-ink-3">Habits done</p>
              <p className="mono text-[2rem] font-semibold leading-10">3<span className="text-lg text-ink-3">/5</span></p>
            </div>
            <div className="flex-1"><DayBar fraction={0.74} label="Sample day bar" /></div>
            <Ring value={5} target={8} label="Sample ring" />
            <Ring value={1} target={1} label="Sample tick" />
            <Button>Button</Button>
          </div>
        </Card>
      </section>
    </div>
  );
}
