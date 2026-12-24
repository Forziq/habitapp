import { LineChart } from "@/components/LineChart";
import { Section } from "@/components/Section";
import { monthName } from "@/lib/dates";
import { currencySymbol, formatMoney } from "@/lib/money";
import type { MonthBar } from "@/server/services/money-charts";

export const whole = (minor: number, currency: string) => formatMoney(Math.round(minor / 100) * 100, currency).replace(/\.00$/, "");

/** "€53 less than this time in November". null: nothing to compare with. */
export function PaceFinding({ pace, paceBefore, before, current, currency }: { pace: number[]; paceBefore: number[] | null; before: string; current: boolean; currency: string }) {
  if (!paceBefore) return null;
  const spent = pace[pace.length - 1];
  // A month that's over is compared with the whole of the one before.
  const same = current ? paceBefore[Math.min(pace.length, paceBefore.length) - 1] : paceBefore[paceBefore.length - 1];
  const gap = Math.round((spent - same) / 100) * 100;
  const then = current ? `this time in ${before}` : before;
  return <p className="text-title text-balance">{gap === 0 ? `The same as ${then}` : <><span className="mono">{whole(Math.abs(gap), currency)}</span> {gap < 0 ? "less" : "more"} than {then}</>}</p>;
}

/** What had been spent by each day, against last month. */
export function PaceChart({ pace, paceBefore, month, before, currency }: { pace: number[]; paceBefore: number[] | null; month: string; before: string; currency: string }) {
  const points = (totals: number[]) => totals.map((minor, day): [number, number] => [day, minor / 100]);
  const days = Math.max(pace.length, paceBefore?.length ?? 0) - 1;
  const chart = {
    lines: [...(paceBefore ? [{ points: points(paceBefore), dashed: true, name: before }] : []), { points: points(pace), name: paceBefore ? month : undefined }],
    label: `Spent ${formatMoney(pace[pace.length - 1], currency)} by day ${pace.length - 1} of ${month}${paceBefore ? `, against ${formatMoney(paceBefore[Math.min(pace.length, paceBefore.length) - 1], currency)} by then in ${before}` : ""}`,
    from: "1",
    to: String(days),
    format: (value: number) => `${currencySymbol(currency)}${value.toLocaleString("en-GB")}`,
  };
  return (
    <>
      <LineChart {...chart} width={330} height={180} className="desk:hidden" />
      <LineChart {...chart} width={620} height={250} className="max-desk:hidden" />
    </>
  );
}

export type InOut = { key: string; name: string; expense: number; income: number; current?: boolean };

/** Money out (solid) and in (outlined), side by side for each week or month. */
export function InOutBars({ columns, label, currency }: { columns: InOut[]; label: string; currency: string }) {
  const top = Math.max(1, ...columns.flatMap((one) => [one.expense, one.income]));
  const height = (minor: number) => ({ height: minor === 0 ? "3px" : `${Math.max(3, (minor / top) * 100)}%` });
  return (
    <div role="img" aria-label={label}>
      <div aria-hidden className="grid gap-2" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}>
        {columns.map((one) => (
          <span key={one.key} className="flex flex-col items-center gap-1.5">
            <span className="flex h-30 items-end gap-[3px] desk:h-38">
              <span title={`${formatMoney(one.expense, currency)} out`} className={`bar-y w-4 origin-bottom rounded-t-[4px] desk:w-6 ${one.expense === 0 ? "bg-track" : "bg-ink"}`} style={height(one.expense)} />
              <span title={`${formatMoney(one.income, currency)} in`} className={`bar-y w-4 origin-bottom rounded-t-[4px] bg-track desk:w-6 ${one.income === 0 ? "" : "inset-ring-2 inset-ring-ink"}`} style={height(one.income)} />
            </span>
            <span className={`mono text-[0.6875rem] ${one.current ? "font-medium text-ink underline decoration-accent decoration-2 underline-offset-4" : "text-ink-2"}`}>{one.name}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/** What the two bars are, and what was left over. */
export function InOutKey({ kept, currency }: { kept: number; currency: string }) {
  return (
    <p className="text-small flex flex-wrap items-center gap-x-4 gap-y-1 text-ink-2">
      <span className="flex items-center gap-1.5"><span aria-hidden className="size-3 rounded-[4px] bg-ink" />Out</span>
      <span className="flex items-center gap-1.5"><span aria-hidden className="size-3 rounded-[4px] bg-track inset-ring-2 inset-ring-ink" />In</span>
      <span className="ml-auto">{kept >= 0 ? "Kept" : "Over by"} <span className={`mono ${kept > 0 ? "text-ok-text" : kept < 0 ? "text-danger" : ""}`}>{whole(Math.abs(kept), currency)}</span></span>
    </p>
  );
}

/** Six months of money out and in, side by side. */
export function SixMonths({ months, today, currency }: { months: MonthBar[]; today: string; currency: string }) {
  const used = months.filter((one) => one.expense + one.income > 0);
  if (used.length === 0) return null;
  const good = used.filter((one) => one.income >= one.expense).length;
  const kept = used.reduce((sum, one) => sum + one.income - one.expense, 0);
  const label = used.map((one) => `${monthName(one.month, today)}: ${formatMoney(one.expense, currency)} out, ${formatMoney(one.income, currency)} in`).join(". ");
  return (
    <Section label="In and out">
      <div className="glass flex flex-col gap-4 rounded-panel p-5 desk:p-6">
        <p className="text-title text-balance">
          {used.length === 1 ? (
            <>{kept >= 0 ? "More came in than went out" : "More went out than came in"}</>
          ) : (
            <>More came in than went out in <span className="mono">{good}</span> of <span className="mono">{used.length}</span> months</>
          )}
        </p>
        <InOutBars label={label} currency={currency} columns={months.map((one, index) => ({ ...one, key: one.month, name: monthName(one.month, today).slice(0, 3), current: index === months.length - 1 }))} />
        <InOutKey kept={kept} currency={currency} />
      </div>
    </Section>
  );
}
