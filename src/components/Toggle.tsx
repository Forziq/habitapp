type Props = { id: string; label: string; checked: boolean; onChange: (checked: boolean) => void };

/** Switch, 51 x 31 visually with a 44 px hit area. */
export function Toggle({ id, label, checked, onChange }: Props) {
  return (
    <label htmlFor={id} className="relative inline-flex size-11 shrink-0 cursor-pointer items-center justify-center">
      <span className="sr-only">{label}</span>
      <input
        id={id}
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer absolute inset-0 size-full cursor-pointer opacity-0"
      />
      <span
        aria-hidden
        className="relative h-[31px] w-[51px] rounded-full bg-fill transition-colors duration-200 peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent motion-reduce:transition-none peer-checked:[&>span]:translate-x-5"
      >
        <span className="absolute left-0.5 top-0.5 size-[27px] rounded-full bg-white shadow transition-transform duration-200 motion-reduce:transition-none" />
      </span>
    </label>
  );
}
