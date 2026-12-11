import { Check } from "lucide-react";

type Props = { value: number; target: number; size: number; label: string };

/** Progress ring in the accent colour. Done is a full ring with a check, never colour alone. */
export function Ring({ value, target, size, label }: Props) {
  const stroke = Math.max(3, size / 9);
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const done = target > 0 && value >= target;
  const fraction = target > 0 ? Math.min(value / target, 1) : 0;

  return (
    <span role="img" aria-label={label} className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      {done && <span aria-hidden className="absolute inset-0 rounded-full bg-accent-fill" />}
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--fill)" strokeWidth={stroke} />
        <circle
          className="ring-progress transition-[stroke-dashoffset] duration-500 ease-[var(--ease-spring)]"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={done ? "var(--accent-fill)" : "var(--accent)"}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - fraction)}
        />
      </svg>
      {done && (
        <Check
          aria-hidden
          strokeWidth={2.5}
          className="check-pop absolute inset-0 m-auto text-white [animation:check-pop_250ms_var(--ease-spring)]"
          style={{ width: size * 0.5, height: size * 0.5 }}
        />
      )}
    </span>
  );
}
