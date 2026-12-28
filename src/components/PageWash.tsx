import type { CSSProperties, ReactNode } from "react";
import "./page-wash.css";

/**
 * Around a page about one thing, like trading's SideLook: the field, the sidebar, the tab bar and every accent-coloured part
 * take its colours. It comes with the page from the server, so the first paint has it, and goes with it (page-motion.ts).
 */
export function PageWash({ css, weights, children }: { /** From lib/page-colours.ts, never from anything typed. */ css: string; /** How strongly each colour shows: --w1 to --w3. */ weights?: CSSProperties; /** Drawn on the colours. */ children?: ReactNode }) {
  return (
    <>
      <style data-wash-style>{css}</style>
      <div data-wash data-backdrop aria-hidden className="page-wash">
        <div className="page-wash-fill" style={weights} />
        {children}
      </div>
    </>
  );
}
