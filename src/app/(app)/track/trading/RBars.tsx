import { dayMonth, instantParts } from "@/lib/dates";
import { formatR, type RResult } from "@/lib/trading";

const SHOWN = 20;
/** A little more than a full stop is slippage. */
const PAST_STOP = -1.05;
const LEFT = 36;

/** The latest trades as bars from zero, a full stop drawn at −1R, so a loss that ran past it stands out. */
export function RBars({ results, without }: { results: RResult[]; /** Trades that had no stop. */ without: number }) {
  const shown = results.slice(-SHOWN);
  const past = shown.filter((one) => one.r < PAST_STOP).length;
  const finding = past === 0 ? "No loss went past your stop" : `${past} of ${shown.length} lost more than your stop`;
  return (
    <section aria-label="Every trade in R" className="glass flex min-w-0 flex-col gap-3 rounded-panel p-5 desk:p-6">
      <h3 className="eyebrow text-ink-2!">Every trade in R</h3>
      {shown.length === 0 ? (
        <p className="text-ink-2">Trades with a stop show here.</p>
      ) : (
        <>
          <p className="text-title text-balance">{finding}</p>
          <Bars shown={shown} label={`${finding}: ${shown.map((one) => formatR(one.r)).join(", ")}`} width={330} height={170} className="desk:hidden" />
          <Bars shown={shown} label={`${finding}: ${shown.map((one) => formatR(one.r)).join(", ")}`} width={480} height={210} className="max-desk:hidden" />
          <p className="text-small text-ink-2">
            The latest is on the right. The dashed line is a full stop.
            {without > 0 && <> <span className="mono">{without}</span> without a stop {without === 1 ? "isn’t" : "aren’t"} shown.</>}
          </p>
        </>
      )}
    </section>
  );
}

function Bars({ shown, label, width, height, className }: { shown: RResult[]; label: string; width: number; height: number; className: string }) {
  const high = Math.max(2, ...shown.map((one) => one.r));
  const low = Math.min(-1.3, ...shown.map((one) => one.r));
  const y = (r: number) => 14 + ((high - r) / (high - low)) * (height - 32);
  const gap = (width - LEFT) / SHOWN;
  const bar = Math.min(22, gap * 0.68);
  const axis = "mono fill-ink-2";
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${width} ${height}`} className={`block w-full overflow-visible ${className}`}>
      {[2, 0].map((r) => (
        <g key={r}>
          <path d={`M${LEFT} ${y(r)}H${width}`} className="stroke-line" />
          <text x={0} y={y(r) + 4} className={axis} fontSize={11}>{r === 0 ? "0" : "+2R"}</text>
        </g>
      ))}
      {shown.map((one, index) => {
        const x = LEFT + 2 + index * gap;
        const past = one.r < PAST_STOP;
        return (
          <g key={index}>
            <rect x={x} y={Math.min(y(0), y(one.r))} width={bar} height={Math.max(2, Math.abs(y(one.r) - y(0)))} rx={2} className={one.r > 0 ? "fill-ok" : one.r < 0 ? "fill-danger" : "fill-ink-3"}>
              <title>{`${dayMonth(instantParts(new Date(one.at).toISOString()).date)}, ${one.name}: ${formatR(one.r)}`}</title>
            </rect>
            {past && <text x={x + bar / 2} y={y(one.r) + 13} textAnchor="middle" className="mono fill-danger" fontSize={11}>{`−${Math.abs(one.r).toFixed(1)}`}</text>}
          </g>
        );
      })}
      <path d={`M${LEFT} ${y(-1)}H${width}`} strokeDasharray="6 4" className="stroke-ink-2" />
      <text x={0} y={y(-1) + 4} className={axis} fontSize={11}>−1R</text>
    </svg>
  );
}
