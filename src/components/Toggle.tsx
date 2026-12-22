type Props = { id: string; label: string; checked: boolean; onChange: (checked: boolean) => void };

/** Switch, 50 x 30 in a 44 px target. */
export function Toggle({ id, label, checked, onChange }: Props) {
  return (
    <label htmlFor={id} className="relative grid h-11 w-14 shrink-0 cursor-pointer place-items-center">
      <span className="sr-only">{label}</span>
      <input
        id={id}
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer absolute inset-0 z-10 size-full cursor-pointer opacity-0"
      />
      <span
        aria-hidden
        className={`relative h-[30px] w-[50px] rounded-full transition-colors duration-base peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent ${
          checked ? "bg-accent" : "bg-track inset-ring-[1.5px] inset-ring-ink-3"
        }`}
      >
        <span className={`absolute left-[5px] top-[5px] size-5 rounded-full transition-[translate,background-color] duration-base ease-standard ${checked ? "translate-x-5 bg-on-accent" : "bg-ink-3"}`} />
      </span>
    </label>
  );
}
