import type { PosterPage } from "@/lib/poster-colours";
import "./page-wash.css";

/**
 * A title's page in its poster's colours, from top to bottom: light or dark as the poster is, whatever the app is in.
 * It scrolls with the page, and comes with it from the server, so the first paint has it.
 */
export function PosterLook({ look }: { look: PosterPage | null }) {
  return look && (
    <>
      <style data-wash-style>{look.css}</style>
      <div data-wash data-ground={look.side} data-backdrop aria-hidden className="page-wash page-sky" />
    </>
  );
}
