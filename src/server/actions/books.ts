"use server";

import { z } from "zod";
import { fetchCover, findBooks as lookUp, type FoundBook } from "@/server/book-lookup";
import { storeImage } from "@/server/media";
import { reportError } from "@/server/report-error";
import * as books from "@/server/services/books";
import { updateHabit } from "@/server/services/habits";
import * as reading from "@/server/services/reading";
import { updateTask } from "@/server/services/tasks";
import { askService, runService, runServiceFor, type ActionResult } from "./result";

const bookQuery = z.string().trim().min(2).max(200);

/** Reads only. null: the database can't be reached. */
export async function findBooks(query: string): Promise<ActionResult<FoundBook[] | null>> {
  return askService(() => {
    const asked = bookQuery.safeParse(query);
    return asked.success ? lookUp(asked.data) : [];
  });
}

/** A book does without its cover, so a failure here is only reported. */
async function saveCover(bookId: number, coverId: number | null | undefined): Promise<void> {
  if (!coverId) return;
  const picture = await fetchCover(coverId);
  if (!picture) return;
  try {
    books.setCover(bookId, (await storeImage("cover", picture)).key);
  } catch (error) {
    reportError("[books] saving a cover failed", error);
  }
}

/** Returns the new book's id. */
export async function addBook(input: books.BookInput, coverId?: number | null): Promise<ActionResult<number>> {
  return runServiceFor(async () => {
    const { id } = books.addBook(input);
    await saveCover(id, coverId);
    return id;
  });
}

export async function updateBook(bookId: number, patch: books.BookPatch, coverId?: number | null): Promise<ActionResult> {
  return runService(async () => {
    books.updateBook(bookId, patch);
    await saveCover(bookId, coverId);
  });
}

export async function deleteBook(bookId: number): Promise<ActionResult> {
  return runService(() => books.deleteBook(bookId));
}

export async function restoreBook(bookId: number): Promise<ActionResult> {
  return runService(() => books.restoreBook(bookId));
}

/** Links a habit to a book, or to none. */
export async function linkHabit(habitId: number, bookId: number | null): Promise<ActionResult> {
  return runService(() => updateHabit(habitId, { bookId }));
}

export async function linkTask(taskId: number, bookId: number | null): Promise<ActionResult> {
  return runService(() => updateTask(taskId, { bookId }));
}

export async function logReading(input: reading.ReadingInput): Promise<ActionResult> {
  return runService(() => reading.logReading(input));
}

export async function updateReading(entryId: number, patch: { summary: string; position: string }): Promise<ActionResult> {
  return runService(() => reading.updateReading(entryId, patch));
}

export async function deleteReading(entryId: number): Promise<ActionResult> {
  return runService(() => reading.deleteReading(entryId));
}

export async function restoreReading(entryId: number): Promise<ActionResult> {
  return runService(() => reading.restoreReading(entryId));
}
