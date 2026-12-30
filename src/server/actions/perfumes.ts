"use server";

import { cookies } from "next/headers";
import { z } from "zod";
import { PERFUME_SHELF } from "@/lib/ai-queue";
import { LARP_COOKIE, VAULT, type Said, type Shelf } from "@/lib/perfumes";
import { env } from "@/server/env";
import { findPerfumes as lookUp } from "@/server/perfume-lookup";
import * as aiQueue from "@/server/services/ai-queue";
import { notFound } from "@/server/services/errors";
import * as add from "@/server/services/perfume-add";
import { checkFound as check, type Checked } from "@/server/services/perfume-check";
import * as describe from "@/server/services/perfume-describe";
import * as perfumes from "@/server/services/perfumes";
import { askService, runService, runServiceFor, type ActionResult } from "./result";

const LARP_SECONDS = 365 * 24 * 60 * 60;
const query = z.string().trim().min(2).max(120);

/** Reads only. null: neither database can be reached. */
export async function findPerfumes(text: string): Promise<ActionResult<perfumes.FoundPerfume[] | null>> {
  return askService(() => {
    const asked = query.safeParse(text);
    return asked.success ? lookUp(asked.data) : [];
  });
}

/** Reads only: how well one that was found fits his taste. */
export async function checkFound(found: perfumes.FoundPerfume): Promise<ActionResult<Checked>> {
  return askService(() => check(found));
}

/** Returns the new perfume's id. */
export async function addFound(found: perfumes.FoundPerfume, shelf: Shelf): Promise<ActionResult<number>> {
  return runServiceFor(async () => (await add.addFoundPerfume(found, shelf)).id);
}

/** One that wasn't found, for Claude to look into. */
export async function addForClaude(name: string, shelf: Shelf): Promise<ActionResult<number>> {
  return runServiceFor(() => add.addByHand({ name, shelf }).id);
}

/** One of Essence Vault's versions the look-up found beside a perfume he has. */
export async function addVersion(perfumeId: number, externalId: string): Promise<ActionResult<number>> {
  return runServiceFor(async () => {
    const version = perfumes.getPerfume(perfumeId).vaultFound.find((one) => one.externalId === externalId);
    if (!version) throw notFound("Unknown version.");
    return (await add.addFoundPerfume({ ...version, source: "scentverdict", house: VAULT, year: null }, "try")).id;
  });
}

/** Shows Essence Vault's perfumes as their originals, or as themselves again. Kept in this browser; nothing about the perfumes changes. */
export async function setLarp(on: boolean): Promise<ActionResult> {
  return runService(async () => {
    const jar = await cookies();
    if (on === true) jar.set(LARP_COOKIE, "1", { httpOnly: true, sameSite: "lax", secure: env.isProduction && env.appUrl.startsWith("https"), path: "/", maxAge: LARP_SECONDS });
    else jar.delete(LARP_COOKIE);
  });
}

export async function updatePerfume(perfumeId: number, patch: perfumes.PerfumePatch): Promise<ActionResult> {
  return runService(() => perfumes.updatePerfume(perfumeId, patch));
}

export async function sayNote(perfumeId: number, note: string, said: Said): Promise<ActionResult> {
  return runService(() => perfumes.sayNote(perfumeId, note, said));
}

export async function deletePerfume(perfumeId: number): Promise<ActionResult> {
  return runService(() => perfumes.deletePerfume(perfumeId));
}

export async function restorePerfume(perfumeId: number): Promise<ActionResult> {
  return runService(() => perfumes.restorePerfume(perfumeId));
}

export async function askClaude(perfumeId: number): Promise<ActionResult> {
  return runService(() => aiQueue.enqueueJob("describe_perfume", perfumeId));
}

export async function cancelClaude(perfumeId: number): Promise<ActionResult> {
  return runService(() => aiQueue.cancelJob("describe_perfume", perfumeId));
}

/** For all his bottles at once: Claude compares them. */
export async function askWhenToWear(): Promise<ActionResult> {
  return runService(() => aiQueue.enqueueJob("wear_perfumes", PERFUME_SHELF));
}

export async function cancelWhenToWear(): Promise<ActionResult> {
  return runService(() => aiQueue.cancelJob("wear_perfumes", PERFUME_SHELF));
}

export async function answerChanges(perfumeId: number, changeId: number | "all", replace: boolean): Promise<ActionResult> {
  return runService(() => describe.answerChanges(perfumeId, changeId, replace));
}

export async function sawMissingShape(perfumeId: number): Promise<ActionResult> {
  return runService(() => describe.sawMissingShape(perfumeId));
}
