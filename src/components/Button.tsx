import Link from "next/link";
import type { ButtonHTMLAttributes, Ref } from "react";

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> & {
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
  /** Its action is running: it keeps its place, tinted, and its words should say so ("Saving…"). */
  working?: boolean;
  ref?: Ref<HTMLButtonElement>;
} & ({ href: string; onClick?: never } | { href?: never; onClick?: ButtonHTMLAttributes<HTMLButtonElement>["onClick"] });

const VARIANTS = {
  primary: "bg-accent font-semibold text-on-accent hover:bg-accent-hover active:bg-accent-press",
  quiet: "row font-medium text-ink hover:border-accent",
  ghost: "font-medium text-accent hover:bg-row",
  danger: "bg-danger-soft font-semibold text-danger",
};
const SIZES = {
  small: "min-h-11 rounded-field px-3.5 text-sm font-medium!",
  large: "min-h-12 rounded-button px-5 text-body",
};

export function buttonClass(variant: keyof typeof VARIANTS = "primary", size: keyof typeof SIZES = "large", working = false): string {
  return `inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap transition-[background-color,border-color,color,scale] duration-fast ease-standard active:scale-[0.97] disabled:active:scale-100 ${SIZES[size]} ${
    working ? "border border-accent bg-accent-soft font-semibold text-ink" : `${VARIANTS[variant]} disabled:opacity-55`
  }`;
}

/** A button, or a link styled as one when `href` is given. */
export function Button({ variant, size, working, className = "", type = "button", href, disabled, ...rest }: Props) {
  const classes = `${buttonClass(variant, size, working)} ${className}`;
  if (href !== undefined) {
    return (
      <Link href={href} className={classes}>
        {rest.children}
      </Link>
    );
  }
  return <button type={type} disabled={disabled || working} className={classes} {...rest} />;
}
