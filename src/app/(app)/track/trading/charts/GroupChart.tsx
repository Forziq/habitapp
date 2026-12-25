import { Scale } from "lucide-react";
import { useCalm } from "@/components/Calm";
import { breakdownColumns, fewNote, fitsColumns, type BreakGroup } from "@/lib/trade-charts";
import { formatPnl, MIN_GROUP, shortPnl, shortR, SOL_CURRENCY, solFigure } from "@/lib/trading";
import { AxisText } from "./marks";

type Amounts = { /** In a row, and for screen readers. */ long: (group: BreakGroup) => string; /** On a column. */ short: (group: BreakGroup) => string };

/** The groups by what is shown: money, or R while money is hidden. Without a stop there's no R, so then the bars have no figures. */
function shownAs(groups: BreakGroup[], currency: string, hidden: boolean): { groups: BreakGroup[]; amounts: Amounts } {
  if (!hidden) return { groups, amounts: { long: ({ net }) => (currency === SOL_CURRENCY ? solFigure(net) : formatPnl(net, currency)), short: ({ net }) => shortPnl(net, currency) } };
  if (groups.every(({ totalR }) => totalR === null)) return { groups, amounts: { long: ({ net }) => (net > 0 ? "Up" : net < 0 ? "Down" : "Even"), short: () => "" } };
  const inR = ({ net }: BreakGroup) => shortR(net / 100);
  return { groups: groups.map((group) => ({ ...group, net: Math.round((group.totalR ?? 0) * 100) })), amounts: { long: inR, short: inR } };
}

const percent = (group: BreakGroup) => (group.winRate === null ? "–" : `${Math.round(group.winRate * 100)}%`);

/** One line for groups too small to judge. */
export function FewNote({ charts }: { charts: BreakGroup[][] }) {
  const notes = charts.map(fewNote);
  if (notes.every((note) => note === null)) return null;
  return (
    <p className="text-small flex items-center gap-2 text-ink-2">
      <Scale aria-hidden strokeWidth={1.8} className="size-4 shrink-0" />
      <span>{notes.every((note) => note === "all") ? "Every group here has" : "Faded groups have"} under <span className="mono">{MIN_GROUP}</span> trades: too few to judge</span>
    </p>
  );
}

type Props = { name: string; groups: BreakGroup[]; currency: string; /** Columns from zero on the futures and forex side, stems with a bead on Solana's. */ shape: "bars" | "stems"; /** In half a panel on desktop. */ half?: boolean };

/** What each group came to, the share it won and its trades. A group too small to judge is a dashed outline without a colour. */
export function GroupChart({ name, groups: given, currency, shape, half = true }: Props) {
  const { hidden } = useCalm();
  const { groups, amounts } = shownAs(given, currency, hidden);
  const width = 322;
  if (!fitsColumns(groups, width)) return <GroupRows name={name} groups={groups} amounts={amounts} />;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-small font-medium text-ink-2">{name}</h3>
        <span className="text-xs text-ink-2">won % · trades</span>
      </div>
      <Columns name={name} groups={groups} amounts={amounts} shape={shape} width={width} height={172} className={half ? "desk:hidden" : ""} />
      {half && <Columns name={name} groups={groups} amounts={amounts} shape={shape} width={shape === "bars" ? 250 : 316} height={shape === "bars" ? 192 : 224} className="max-desk:hidden" />}
    </div>
  );
}

function Columns({ name, groups, amounts, shape, width, height, className }: Pick<Props, "name" | "groups" | "shape"> & { amounts: Amounts; width: number; height: number; className: string }) {
  const { zero, columns, names } = breakdownColumns({ groups, width, height, shape });
  const used = groups.filter((group) => group.trades > 0);
  const label = `By ${name.toLowerCase()}: ${used.map((group) => `${group.label}, ${amounts.long(group)}, ${group.winRate === null ? "none won or lost" : `${percent(group)} won`}, ${group.trades} ${group.trades === 1 ? "trade" : "trades"}${group.enough ? "" : ", too few to judge"}`).join("; ")}`;
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${width} ${height}`} className={`block w-full ${className}`}>
      <path d={`M0 ${zero}H${width}`} strokeOpacity={0.8} className="stroke-ink-3" />
      {columns.map(({ group, x, y, r, width: size, height: tall, labelY }) => {
        const down = group.net < 0;
        const [line, text] = !group.enough ? ["stroke-ink-3", "fill-ink-2"] : down ? ["stroke-down", "fill-down"] : ["stroke-up", "fill-up-text"];
        const faded = group.enough ? undefined : { fill: "color-mix(in srgb, var(--ink-3) 14%, transparent)" };
        const fill = !group.enough ? "" : down ? (shape === "bars" ? "fill-down-soft" : "fill-surface") : "fill-up";
        const edge = zero + (y > zero ? 1 : -1) * Math.max(0, Math.abs(y - zero) - r);
        return (
          <g key={group.key}>
            {group.trades > 0 && (shape === "bars" ? (
              <rect x={x - size / 2} y={Math.min(y, zero)} width={size} height={tall} rx={2} strokeWidth={group.enough ? 1.5 : 1.2} strokeDasharray={group.enough ? undefined : "3 3"} className={`${fill} ${line}`} style={faded} />
            ) : (
              <>
                <path d={`M${x} ${zero}V${edge}`} strokeWidth={group.enough ? 2 : 1.4} strokeDasharray={group.enough ? undefined : "3 3"} className={line} />
                <circle cx={x} cy={y} r={r} strokeWidth={group.enough ? 2 : 1.4} strokeDasharray={group.enough ? undefined : "3 3"} className={`${fill} ${line}`} style={faded} />
              </>
            ))}
            {group.trades > 0 && <AxisText x={x} y={labelY} anchor="middle" className={`font-medium ${text}`}>{amounts.short(group)}</AxisText>}
            <AxisText x={x} y={names} anchor="middle" className="fill-ink">{group.short}</AxisText>
            <AxisText x={x} y={names + 14} anchor="middle">{percent(group)}</AxisText>
            {group.trades > 0 && <AxisText x={x} y={names + 28} anchor="middle">{group.trades}×</AxisText>}
          </g>
        );
      })}
    </svg>
  );
}

/** The same as rows, for names that don't fit under a column. */
function GroupRows({ name, groups, amounts }: Pick<Props, "name" | "groups"> & { amounts: Amounts }) {
  const most = Math.max(1, ...groups.map((group) => Math.abs(group.net)));
  return (
    <div>
      <h3 className="text-small font-medium text-ink-2">{name}</h3>
      <ul className="divide-y divide-line">
        {groups.map((group) => {
          const down = group.net < 0;
          const bar = !group.enough ? "border-[1.2px] border-dashed border-ink-3" : down ? "border-[1.5px] border-down bg-down-soft" : "bg-up";
          return (
            <li key={group.key} className="grid min-h-12 grid-cols-[minmax(0,1.2fr)_minmax(0,1.1fr)_auto] items-center gap-2.5 py-1.5">
              <span className="min-w-0">
                <span className="block text-sm font-medium wrap-anywhere">{group.label}</span>
                <span className="mono block text-xs leading-5 text-ink-2">{percent(group)} won · {group.trades}×{!group.enough && <span className="sr-only">, too few to judge</span>}</span>
              </span>
              <span aria-hidden className="relative h-5">
                <span className="absolute inset-y-0 left-1/2 w-px bg-ink-3/40" />
                <span className={`absolute inset-y-1 rounded-[2px] ${down ? "right-1/2" : "left-1/2"} ${bar}`} style={{ width: `${(Math.abs(group.net) / most) * 50}%`, ...(!group.enough && { background: "color-mix(in srgb, var(--ink-3) 14%, transparent)" }) }} />
              </span>
              <span className={`mono min-w-20 text-right text-sm font-medium ${!group.enough ? "text-ink-2" : down ? "text-down" : "text-up-text"}`}>{amounts.long(group)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
