"use server";

import { z } from "zod";
import { MEDIA_KINDS, type MediaKind } from "@/lib/media";
import { fetchCover, findMedia as lookUp, type FoundMedia } from "@/server/media-lookup";
import { storeImage } from "@/server/media";
import { reportError } from "@/server/report-error";
import * as media from "@/server/services/media-items";
import { askService, runService, runServiceFor, type ActionResult } from "./result";

const lookup = z.object({ kind: z.enum(MEDIA_KINDS), query: z.string().trim().min(2).max(200) });

/** Reads only. null: the database can't be reached. */
export async function findMedia(kind: MediaKind, query: string): Promise<ActionResult<FoundMedia[] | null>> {
  return askService(() => {
    const asked = lookup.safeParse({ kind, query });
    return asked.success ? lookUp(asked.data.kind, asked.data.query) : [];
  });
}

/** A title does without its cover, so a failure here is only reported. */
async function saveCover(mediaId: number, address: string | null | undefined): Promise<void> {
  if (typeof address !== "string") return;
  const picture = await fetchCover(address);
  if (!picture) return;
  try {
    media.setCover(mediaId, (await storeImage("cover", picture)).key);
  } catch (error) {
    reportError("[media] saving a cover failed", error);
  }
}

/** Returns the new title's id. */
export async function addMedia(input: media.MediaInput, cover?: string | null): Promise<ActionResult<number>> {
  return runServiceFor(async () => {
    const { id } = media.addMedia(input);
    await saveCover(id, cover);
    return id;
  });
}

export async function updateMedia(mediaId: number, patch: media.MediaPatch, cover?: string | null): Promise<ActionResult> {
  return runService(async () => {
    media.updateMedia(mediaId, patch);
    await saveCover(mediaId, cover);
  });
}

export async function deleteMedia(mediaId: number): Promise<ActionResult> {
  return runService(() => media.deleteMedia(mediaId));
}

export async function restoreMedia(mediaId: number): Promise<ActionResult> {
  return runService(() => media.restoreMedia(mediaId));
}
