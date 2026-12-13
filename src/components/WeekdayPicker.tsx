export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** Seven day buttons in a row. `value` has bit 0 for Monday … bit 6 for Sunday. */
export function WeekdayPicker({ value, onToggle }: { value: number; onToggle: (bit: number) => void }) {
  return (
    <div role="group" aria-label="Days" className="fade-in grid grid-cols-7 gap-1">
      {DAYS.map((day, bit) => {
        const on = (value & (1 << bit)) !== 0;
        return (
          <button
            key={day}
            type="button"
            aria-label={day}
            aria-pressed={on}
            onClick={() => onToggle(bit)}
            className={`h-11 rounded-control border text-sm font-semibold transition-colors duration-fast ${
              on ? "border-accent-ring bg-accent-soft text-accent-text" : "border-line bg-surface text-ink-2 hover:bg-raised"
            }`}
          >
            {day[0]}
          </button>
        );
      })}
    </div>
  );
}
