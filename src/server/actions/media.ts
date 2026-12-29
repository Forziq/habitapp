"use server";

import { z } from "zod";
import { MEDIA_KINDS, type MediaKind } from "@/lib/media";
import { dropPicture, savePicture } from "@/server/media-covers";
import { findMedia as lookUp, type FoundMedia } from "@/server/media-lookup";
import { chooseTitle as choose, refreshDueDetails, titleChoices, type TitleChoice } from "@/server/services/media-details";
import * as media from "@/server/services/media-items";
import { answerScene, askForScene, bringSceneBack, type SceneAnswer } from "@/server/services/media-scenes";
import { askService, runService, runServiceFor, type ActionResult } from "./result";

const lookup = z.object({ kind: z.enum(MEDIA_KINDS), query: z.string().trim().min(2).max(200) });

/** Reads only. null: the database can't be reached. */
export async function findMedia(kind: MediaKind, query: string): Promise<ActionResult<FoundMedia[] | null>> {
  return askService(() => {
    const asked = lookup.safeParse({ kind, query });
    return asked.success ? lookUp(asked.data.kind, asked.data.query) : [];
  });
}

/** The picture of the one he picked. A title does without. */
async function saveCover(mediaId: number, address: string | null | undefined, isTmdb: boolean): Promise<void> {
  const cover = await savePicture(address);
  if (cover) await dropPicture(media.setCover(mediaId, cover, isTmdb));
}

const isTmdb = ({ externalId }: Pick<media.MediaPatch, "externalId">) => externalId?.startsWith("tmdb:") ?? false;

/** Returns the new title's id. The rest of its details come a moment later. */
export async function addMedia(input: media.MediaInput, cover?: string | null): Promise<ActionResult<number>> {
  return runServiceFor(async () => {
    const { id } = media.addMedia(input);
    await saveCover(id, cover, isTmdb(input));
    void refreshDueDetails();
    return id;
  });
}

export async function updateMedia(mediaId: number, patch: media.MediaPatch, cover?: string | null): Promise<ActionResult> {
  return runService(async () => {
    media.updateMedia(mediaId, patch);
    await saveCover(mediaId, cover, isTmdb(patch));
    if (patch.externalId !== undefined) void refreshDueDetails();
  });
}

/** Reads only: up to six titles it could be. null: the database can't be reached. */
export async function findChoices(mediaId: number): Promise<ActionResult<TitleChoice[] | null>> {
  return askService(() => titleChoices(mediaId));
}

/** null: none of them. */
export async function chooseTitle(mediaId: number, externalId: string | null): Promise<ActionResult> {
  return runService(() => choose(mediaId, externalId));
}

/** Keep, try again or just the gradient. */
export async function answerBackground(mediaId: number, answer: SceneAnswer): Promise<ActionResult> {
  return runService(() => answerScene(mediaId, answer));
}

/** Undo for “just the gradient”. */
export async function bringBackground(mediaId: number, state: "drawn" | "kept"): Promise<ActionResult> {
  return runService(() => bringSceneBack(mediaId, state));
}

export async function askForBackground(mediaId: number): Promise<ActionResult> {
  return runService(() => askForScene(mediaId));
}

export async function deleteMedia(mediaId: number): Promise<ActionResult> {
  return runService(() => media.deleteMedia(mediaId));
}

export async function restoreMedia(mediaId: number): Promise<ActionResult> {
  return runService(() => media.restoreMedia(mediaId));
}
