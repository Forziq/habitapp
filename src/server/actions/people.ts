"use server";

import * as people from "@/server/services/people";
import { askService, runService, runServiceFor, type ActionResult } from "./result";

const SEARCH_SHOWN = 20;

/** Reads only. Without a question, everyone by name. */
export async function findPeople(query: string): Promise<ActionResult<people.PersonResult[]>> {
  return askService(() => (query.trim() ? people.searchPeople([query], SEARCH_SHOWN) : people.listPeople().map((person) => ({ ...person, score: 0, matches: [] }))));
}

/** Returns the new person's id. */
export async function addPerson(input: people.PersonInput): Promise<ActionResult<number>> {
  return runServiceFor(() => people.addPerson(input).id);
}

export async function updatePerson(personId: number, patch: people.PersonPatch): Promise<ActionResult> {
  return runService(() => people.updatePerson(personId, patch));
}

export async function deletePerson(personId: number): Promise<ActionResult> {
  return runService(() => people.deletePerson(personId));
}

export async function restorePerson(personId: number): Promise<ActionResult> {
  return runService(() => people.restorePerson(personId));
}

export async function addPersonLine(kind: people.LineKind, personId: number, text: string): Promise<ActionResult> {
  return runService(() => people.addLine(kind, personId, text));
}

export async function updatePersonLine(kind: people.LineKind, lineId: number, text: string): Promise<ActionResult> {
  return runService(() => people.updateLine(kind, lineId, text));
}

export async function deletePersonLine(kind: people.LineKind, lineId: number): Promise<ActionResult> {
  return runService(() => people.deleteLine(kind, lineId));
}

export async function restorePersonLine(kind: people.LineKind, lineId: number): Promise<ActionResult> {
  return runService(() => people.restoreLine(kind, lineId));
}

export async function setGiftGiven(giftId: number, given: boolean): Promise<ActionResult> {
  return runService(() => people.setGiven(giftId, given));
}

/** Adds a group, or changes the one with this id. */
export async function saveGroup(groupId: number | null, input: people.GroupInput): Promise<ActionResult> {
  return runService(() => (groupId === null ? people.addGroup(input) : people.updateGroup(groupId, input)));
}

export async function deleteGroup(groupId: number): Promise<ActionResult> {
  return runService(() => people.deleteGroup(groupId));
}
