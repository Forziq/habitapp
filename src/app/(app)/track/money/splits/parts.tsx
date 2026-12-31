import { Badge } from "@/components/Badge";
import { ToneSquare } from "@/components/TonePicker";
import { TONE_CHOICES, type Tone } from "@/lib/classes";
import { formatMoney, HOME_CURRENCY } from "@/lib/money";
import { formatPercent, LEFT_OVER, type SplitPart } from "@/lib/splits";

export const euro = (minor: number) => formatMoney(minor, HOME_CURRENCY);

/** "30%", or "€200.00 first". */
export const PartRule = ({ kind, value }: Pick<SplitPart, "kind" | "value">) => (kind === "percent" ? <span className="mono">{formatPercent(value)}</span> : <><span className="mono">{euro(value)}</span> first</>);

/** Four colours; the parts after those share the grey. */
const toneOf = (index: number): Tone => TONE_CHOICES[index] ?? "slate";

type Part = { name: string; /** null: there is no amount yet. */ minor: number | null; rule?: Pick<SplitPart, "kind" | "value">; short?: number };

/** One bar in parts, then each part with what it gets. What is left over stays empty in the bar. */
export function SplitParts({ parts, left }: { parts: Part[]; left: number }) {
  const whole = parts.reduce((sum, part) => sum + (part.minor ?? 0), left);
  return (
    <div className="flex flex-col gap-2">
      <div aria-hidden className="flex h-3.5 gap-0.5 overflow-hidden rounded-[4px] bg-track">
        {parts.map((part, index) => (part.minor ? <span key={part.name} data-tone={toneOf(index)} className="min-w-[3px] bg-tone" style={{ width: `${(part.minor / whole) * 100}%` }} /> : null))}
      </div>
      <ul aria-label="Parts" className="divide-y divide-line">
        {parts.map((part, index) => (
          <li key={part.name} className="flex min-h-14 items-center gap-3 py-2">
            <ToneSquare tone={toneOf(index)} className="size-3" />
            <span className="min-w-0 flex-1">
              <span className="block font-medium wrap-anywhere">{part.name}</span>
              {part.rule && <span className="text-small block text-ink-2"><PartRule {...part.rule} /></span>}
              {part.short ? <Badge tone="warn" className="mt-1"><span className="mono">{euro(part.short)}</span> short</Badge> : null}
            </span>
            {part.minor !== null && <span className="figure-sm whitespace-nowrap">{euro(part.minor)}</span>}
          </li>
        ))}
        {left > 0 && (
          <li className="flex min-h-14 items-center gap-3 py-2 text-ink-2">
            <span aria-hidden className="size-3 shrink-0 rounded-[3px] border-[1.5px] border-dashed border-ink-3" />
            <span className="flex-1 font-medium">{LEFT_OVER}</span>
            <span className="figure-sm whitespace-nowrap">{euro(left)}</span>
          </li>
        )}
      </ul>
    </div>
  );
}
