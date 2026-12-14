import { Check } from "lucide-react";
import { TONES, type Tone } from "@/lib/classes";
import { capitalise } from "@/lib/dates";

/** Five swatches that tell modules and calendars apart. */
export function TonePicker({ name, value, onChange }: { name: string; value: Tone; onChange: (tone: Tone) => void }) {
  return (
    <fieldset>
      <legend className="text-label mb-1.5 text-ink-3">Colour</legend>
      <div className="flex flex-wrap gap-2">
        {TONES.map((tone) => (
          <label
            key={tone}
            data-tone={tone}
            title={capitalise(tone)}
            className={`flex size-11 cursor-pointer items-center justify-center rounded-full bg-tone text-surface has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent ${
              tone === value ? "outline-2 outline-offset-2 outline-ink" : ""
            }`}
          >
            <input type="radio" name={name} value={tone} aria-label={capitalise(tone)} checked={tone === value} onChange={() => onChange(tone)} className="sr-only" />
            {tone === value && <Check aria-hidden strokeWidth={2.5} className="size-5" />}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
