type Props = { id: string; label: string; checked: boolean; onChange: (checked: boolean) => void };

/** Switch, 51 x 31 visually with a 44 px hit area. */
export function Toggle({ id, label, checked, onChange }: Props) {
  return (
    <label htmlFor={id} className="relative inline-flex h-11 w-[51px] shrink-0 cursor-pointer items-center justify-center">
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
        className="relative h-[31px] w-[51px] rounded-full bg-track transition-colors duration-base peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent peer-checked:[&>span]:translate-x-5"
      >
        <span className="absolute left-[3px] top-[3px] size-[25px] rounded-full bg-white shadow-[0_1px_2px_rgb(0_0_0/0.2)] transition-transform duration-base ease-standard" />
      </span>
    </label>
  );
}
