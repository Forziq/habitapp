import Link from "next/link";
import type { ButtonHTMLAttributes } from "react";

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> & {
  variant?: "filled" | "tinted" | "plain" | "destructive";
  size?: "large";
} & ({ href: string; onClick?: never } | { href?: never; onClick?: ButtonHTMLAttributes<HTMLButtonElement>["onClick"] });

const VARIANTS = {
  filled: "bg-accent-fill text-white disabled:bg-fill disabled:text-label-2",
  tinted: "bg-fill text-accent-text disabled:text-label-2",
  plain: "text-accent-text disabled:text-label-2",
  destructive: "bg-bg text-danger disabled:text-label-2",
};

/** A button, or a link styled as one when `href` is given. */
export function Button({ variant = "filled", size, className = "", type = "button", href, ...rest }: Props) {
  const classes = `text-headline inline-flex items-center justify-center gap-2 rounded-[14px] px-5 ${
    size === "large" ? "min-h-[50px]" : "min-h-11"
  } ${VARIANTS[variant]} ${className}`;
  if (href !== undefined) {
    return (
      <Link href={href} className={classes}>
        {rest.children}
      </Link>
    );
  }
  return <button type={type} className={classes} {...rest} />;
}
