import type { ButtonHTMLAttributes } from "react";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "filled" | "tinted" | "plain" | "destructive";
  size?: "large";
};

const VARIANTS = {
  filled: "bg-accent-fill text-white disabled:bg-fill disabled:text-label-2",
  tinted: "bg-bg text-accent-text disabled:text-label-2",
  plain: "text-accent-text disabled:text-label-2",
  destructive: "bg-bg text-danger disabled:text-label-2",
};

export function Button({ variant = "filled", size, className = "", type = "button", ...rest }: Props) {
  return (
    <button
      type={type}
      className={`text-headline inline-flex items-center justify-center gap-2 rounded-[14px] px-5 ${
        size === "large" ? "min-h-[50px]" : "min-h-11"
      } ${VARIANTS[variant]} ${className}`}
      {...rest}
    />
  );
}
