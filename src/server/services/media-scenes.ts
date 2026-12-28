// What a title's page looks like: its poster's colours, and the scene Claude drew for it as a recipe (lib/scene.ts).
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { mediaScenes } from "@/db/schema";
import { posterPage, type PosterPage } from "@/lib/poster-colours";
import { isGround } from "@/lib/poster-ground";
import { fitScene, sceneRecipe, unseen, type SceneRecipe } from "@/lib/scene";
import { invalid, parseInput } from "./errors";
import { requireMedia } from "./media-items";
import { id } from "./validation";

export type TitleLook = PosterPage & { scene: SceneRecipe | null };

/** Null: it has no poster, so its page keeps the app's own look. */
export function titleLook(mediaId: number, ownAccent: string): TitleLook | null {
  const { colours, ground } = requireMedia(mediaId);
  const page = posterPage(colours, ground, ownAccent);
  if (!page) return null;
  const recipe = getDb().select({ recipe: mediaScenes.recipe }).from(mediaScenes).where(eq(mediaScenes.mediaId, mediaId)).get()?.recipe ?? null;
  // One from before a change of the rules leaves the colours.
  const parsed = sceneRecipe.safeParse(recipe);
  return { ...page, scene: parsed.success ? fitScene(parsed.data, page.ground).scene : null };
}

export const sceneInput = z.strictObject({
  id,
  scene: sceneRecipe.nullable().describe("The recipe, or null for none: only the poster's colours."),
  keep: z.boolean().default(false).describe("Only when Egor has said it stays as it is: it's never drawn again by itself."),
});

/** Draws a title's scene, live at once. Says what the app changed so that the page still reads. */
export function saveScene(input: z.input<typeof sceneInput>): { title: string; leftOut: string[] } {
  const { id: mediaId, scene: recipe, keep } = parseInput(sceneInput, input);
  const { title, ground } = requireMedia(mediaId);
  let leftOut: string[] = [];
  if (recipe) {
    if (!isGround(ground)) throw invalid(`“${title}” has no poster yet, so there's nothing to draw it from.`);
    const wrong = unseen(recipe, ground);
    if (wrong.length > 0) throw invalid(wrong.join(" "));
    leftOut = fitScene(recipe, ground).leftOut;
  }
  const values = { recipe, state: recipe === null ? ("none" as const) : keep ? ("kept" as const) : ("drawn" as const), note: "", updatedAt: new Date() };
  getDb().insert(mediaScenes).values({ mediaId, ...values }).onConflictDoUpdate({ target: mediaScenes.mediaId, set: values }).run();
  return { title, leftOut };
}
