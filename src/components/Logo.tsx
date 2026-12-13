/** The app's mark: an open ring. */
export function Logo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 26 26" fill="none" strokeWidth={3.5} aria-hidden className="shrink-0 -rotate-90">
      <circle cx={13} cy={13} r={10} className="stroke-track" />
      <circle cx={13} cy={13} r={10} strokeLinecap="round" strokeDasharray="62.8" strokeDashoffset="16" className="stroke-accent-ring" />
    </svg>
  );
}
