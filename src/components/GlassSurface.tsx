import type { ComponentPropsWithoutRef, ElementType } from "react";

type GlassSurfaceProps = { as?: ElementType } & ComponentPropsWithoutRef<"div">;

/** The Liquid Glass material (see `.glass` in globals.css). Only for floating controls. */
export function GlassSurface({ as: Tag = "div", className = "", ...rest }: GlassSurfaceProps) {
  return <Tag className={`glass ${className}`} {...rest} />;
}
