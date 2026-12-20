"use server";

import type { ClaudeModule } from "@/lib/claude-access";
import * as settings from "@/server/services/settings";
import { runService, type ActionResult } from "./result";

export async function updateSettings(input: settings.SettingsInput): Promise<ActionResult> {
  return runService((user) => settings.updateSettings(user.id, input));
}

export async function setClaudeAccess(module: ClaudeModule, on: boolean): Promise<ActionResult> {
  return runService((user) => settings.setClaudeAccess(user.id, module, on));
}
