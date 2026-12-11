import type { ComponentPropsWithoutRef, ElementType, Ref } from "react";

type GlassSurfaceProps = { as?: ElementType; ref?: Ref<HTMLElement> } & ComponentPropsWithoutRef<"div">;

/** The Liquid Glass material (see `.glass` in globals.css). Only for floating controls. */
export function GlassSurface({ as: Tag = "div", className = "", ...rest }: GlassSurfaceProps) {
  return <Tag className={`glass ${className}`} {...rest} />;
}
