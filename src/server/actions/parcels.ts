"use server";

import { refreshDueParcels, resumeParcels } from "@/server/services/parcel-tracking";
import * as parcels from "@/server/services/parcels";
import { runService, type ActionResult } from "./result";

/** Tells 17TRACK at once, so he sees straight away when it can't tell whose a parcel is. */
async function follow(change: () => parcels.ParcelView): Promise<void> {
  if (change().tracking !== "queued") return;
  resumeParcels();
  await refreshDueParcels();
}

export async function createParcel(input: parcels.ParcelInput): Promise<ActionResult> {
  return runService(() => follow(() => parcels.createParcel(input)));
}

export async function updateParcel(parcelId: number, input: parcels.ParcelPatch): Promise<ActionResult> {
  return runService(() => follow(() => parcels.updateParcel(parcelId, input)));
}

export async function retryParcel(parcelId: number): Promise<ActionResult> {
  return runService(() => follow(() => parcels.retryParcel(parcelId)));
}

/** For a page with a parcel that has just been added: its first news comes within seconds. */
export async function checkParcels(): Promise<ActionResult> {
  return runService(() => refreshDueParcels());
}

export async function markArrived(parcelId: number): Promise<ActionResult> {
  return runService(() => parcels.markArrived(parcelId));
}

export async function markNotArrived(parcelId: number): Promise<ActionResult> {
  return runService(() => parcels.markNotArrived(parcelId));
}

export async function deleteParcel(parcelId: number): Promise<ActionResult> {
  return runService(() => parcels.deleteParcel(parcelId));
}

export async function restoreParcel(parcelId: number): Promise<ActionResult> {
  return runService(() => parcels.restoreParcel(parcelId));
}
