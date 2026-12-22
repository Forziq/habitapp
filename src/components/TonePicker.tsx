import { TONE_CHOICES, TONE_NAMES, type Tone } from "@/lib/classes";
import { chipClass } from "./Chip";

/** The square in a module's or calendar's colour. Its name always stands beside it. */
export function ToneSquare({ tone, className = "size-2.5" }: { tone: Tone; className?: string }) {
  return <span aria-hidden data-tone={tone} className={`inline-block shrink-0 rounded-[3px] bg-tone ${className}`} />;
}

/** Four squares that tell modules and calendars apart, and the old one if it's still in use. */
export function TonePicker({ name, value, onChange }: { name: string; value: Tone; onChange: (tone: Tone) => void }) {
  const tones: Tone[] = TONE_CHOICES.some((tone) => tone === value) ? [...TONE_CHOICES] : [...TONE_CHOICES, value];
  return (
    <fieldset>
      <legend className="text-field-label mb-1.5">Colour</legend>
      <div className="flex gap-2">
        {tones.map((tone) => (
          <label
            key={tone}
            title={TONE_NAMES[tone]}
            className={`${chipClass(tone === value)} flex-1 cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent`}
          >
            <input type="radio" name={name} value={tone} aria-label={TONE_NAMES[tone]} checked={tone === value} onChange={() => onChange(tone)} className="sr-only" />
            <ToneSquare tone={tone} className="size-5 rounded-md!" />
          </label>
        ))}
      </div>
    </fieldset>
  );
}
