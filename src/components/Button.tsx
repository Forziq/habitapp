import Link from "next/link";
import type { ButtonHTMLAttributes } from "react";

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> & {
  variant?: "primary" | "quiet" | "ghost" | "danger";
  size?: "large";
} & ({ href: string; onClick?: never } | { href?: never; onClick?: ButtonHTMLAttributes<HTMLButtonElement>["onClick"] });

const VARIANTS = {
  primary: "bg-accent px-4 text-on-accent hover:bg-accent-hover active:bg-accent-press",
  quiet: "bg-raised px-4 text-ink hover:bg-line",
  ghost: "px-2 text-accent-text hover:bg-raised",
  danger: "bg-danger-soft px-4 text-danger",
};

export function buttonClass(variant: keyof typeof VARIANTS = "primary", size?: "large"): string {
  return `inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-control text-control font-semibold transition-[background-color,color,scale] duration-fast ease-standard active:scale-[0.97] disabled:bg-raised disabled:text-ink-3 disabled:active:scale-100 ${
    size === "large" ? "min-h-13" : "min-h-11"
  } ${VARIANTS[variant]}`;
}

/** A button, or a link styled as one when `href` is given. */
export function Button({ variant, size, className = "", type = "button", href, ...rest }: Props) {
  const classes = `${buttonClass(variant, size)} ${className}`;
  if (href !== undefined) {
    return (
      <Link href={href} className={classes}>
        {rest.children}
      </Link>
    );
  }
  return <button type={type} className={classes} {...rest} />;
}
