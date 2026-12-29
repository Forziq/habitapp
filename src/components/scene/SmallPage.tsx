import { MEDIA_KIND_NAMES, MEDIA_STATUSES, MEDIA_WORDS } from "@/lib/media";
import { QUIET, skyOf, type Ground } from "@/lib/poster-ground";
import type { SceneRecipe } from "@/lib/scene";
import type { MediaView } from "@/server/services/media-items";
import { Scene } from "./Scene";

const LONG_NAME = 24;

/** A title's page as a small, living picture of itself. What it links to says the same in words. */
export function SmallPage({ item, ground, scene }: { item: Pick<MediaView, "kind" | "title" | "creator" | "year" | "cover">; ground: Ground; scene: SceneRecipe | null }) {
  return (
    <span aria-hidden className="small-page rounded-field shadow-menu">
      <div data-scene-small style={{ background: skyOf(ground), color: QUIET[ground.side] }}>
        {scene && <Scene small scene={scene} ground={ground} />}
        <div className="relative flex h-full flex-col gap-4 px-6 pt-12">
          <span data-poster="small" className="block aspect-2/3 w-54 self-center overflow-hidden rounded-panel shadow-menu">
            {/* eslint-disable-next-line @next/next/no-img-element -- a signed link to the app's own storage */}
            {item.cover && <img src={item.cover.full} alt="" className="size-full object-cover" />}
          </span>
          <span className="eyebrow mt-2 truncate text-inherit!">{[MEDIA_KIND_NAMES[item.kind], item.creator].filter(Boolean).join(" · ")}</span>
          <span data-scene-title className={`-mt-2 line-clamp-2 font-semibold tracking-[-0.035em] ${item.title.length > LONG_NAME ? "text-[2rem] leading-[1.08]" : "text-[2.5rem] leading-[1.02]"}`}>{item.title}</span>
          <span className="flex rounded-button bg-[color-mix(in_oklab,currentColor_14%,transparent)] py-3 text-sm font-medium">
            {MEDIA_STATUSES.map((status) => <span key={status} className="flex-1 text-center">{MEDIA_WORDS[item.kind].status[status]}</span>)}
          </span>
        </div>
      </div>
    </span>
  );
}
