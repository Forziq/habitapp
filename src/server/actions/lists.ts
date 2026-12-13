"use server";

import * as lists from "@/server/services/lists";
import { runService, type ActionResult } from "./result";

export async function createList(name: string): Promise<ActionResult> {
  return runService(() => lists.createList(name));
}

export async function renameList(listId: number, name: string): Promise<ActionResult> {
  return runService(() => lists.renameList(listId, name));
}

export async function reorderLists(ids: number[]): Promise<ActionResult> {
  return runService(() => lists.reorderLists(ids));
}

export async function deleteList(listId: number): Promise<ActionResult> {
  return runService(() => lists.deleteList(listId));
}
