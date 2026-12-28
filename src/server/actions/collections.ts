"use server";

import * as collections from "@/server/services/collections";
import { askService, runService, runServiceFor, type ActionResult } from "./result";

/** Returns the new one's id. */
export async function createCollection(input: collections.NewCollection): Promise<ActionResult<number>> {
  return runServiceFor(() => collections.createCollection(input).id);
}

export async function updateCollection(collectionId: number, patch: collections.CollectionPatch): Promise<ActionResult> {
  return runService(() => collections.updateCollection(collectionId, patch));
}

export async function deleteCollection(collectionId: number): Promise<ActionResult> {
  return runService(() => collections.deleteCollection(collectionId));
}

export async function restoreCollection(collectionId: number): Promise<ActionResult> {
  return runService(() => collections.restoreCollection(collectionId));
}

/** The page is there already, so nothing has to be drawn again. */
export async function openCollection(collectionId: number): Promise<void> {
  await askService(() => collections.openCollection(collectionId));
}

export async function addTitles(collectionId: number, mediaIds: number[]): Promise<ActionResult> {
  return runService(() => collections.addTitles(collectionId, mediaIds));
}

export async function takeOut(collectionId: number, mediaId: number, undo = false): Promise<ActionResult> {
  return runService(() => collections.takeOut(collectionId, mediaId, undo));
}

export async function updatePlace(collectionId: number, mediaId: number, patch: Parameters<typeof collections.updatePlace>[2]): Promise<ActionResult> {
  return runService(() => collections.updatePlace(collectionId, mediaId, patch));
}

export async function moveTitle(collectionId: number, mediaId: number, to: number): Promise<ActionResult> {
  return runService(() => collections.moveTitle(collectionId, mediaId, to));
}
