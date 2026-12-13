"use server";

import * as settings from "@/server/services/settings";
import { runService, type ActionResult } from "./result";

export async function updateSettings(input: settings.SettingsInput): Promise<ActionResult> {
  return runService((user) => settings.updateSettings(user.id, input));
}
