import type { TitleLook } from "@/server/services/media-scenes";
import { Scene } from "./scene/Scene";
import "./page-wash.css";

/**
 * A title's page in its poster's colours, from top to bottom: light or dark as the poster is, whatever the app is in.
 * With a scene, what hangs in the air round the poster goes on over the page. It scrolls with the page, and comes with it from the server, so the first paint has it.
 */
export function PosterLook({ look }: { look: TitleLook | null }) {
  return look && (
    <>
      <style data-wash-style>{look.css}</style>
      {look.scene ? <Scene scene={look.scene} ground={look.ground} /> : <div data-wash data-ground={look.ground.side} data-backdrop aria-hidden className="page-wash page-sky" />}
    </>
  );
}
