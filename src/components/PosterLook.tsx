import { posterStyle } from "@/lib/poster-colours";
import { PageWash } from "./PageWash";

/** A title's page in its poster's colours. A grey poster, or none, leaves the app's own look. */
export function PosterLook({ colours }: { colours: string[] | null }) {
  const css = posterStyle(colours);
  return css && <PageWash css={css} />;
}
