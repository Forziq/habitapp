"use client";

import { startTransition, useOptimistic } from "react";
import { useToast } from "@/components/Toast";
import { accentStyle } from "@/lib/accent";
import { updateSettings } from "@/server/actions/settings";
import type { AppSettings } from "@/server/services/settings";

/** Applies the look at once: the same attributes and variables the root layout renders. */
function applyLook({ theme, darkStyle, motion, pageMotion, accent, tradingNeutralColours }: AppSettings) {
  const { dataset } = document.documentElement;
  dataset.theme = theme;
  dataset.dark = darkStyle;
  dataset.motion = motion;
  dataset.pageMotion = pageMotion;
  dataset.results = tradingNeutralColours ? "neutral" : "colour";
  const style = document.getElementById("accent-style");
  if (style) style.textContent = accentStyle(accent);
}

/** The settings, each change shown and applied at once, and taken back if it couldn't be saved. */
export function useSettings(settings: AppSettings) {
  const toast = useToast();
  const [current, patch] = useOptimistic(settings, (state, change: Partial<AppSettings>) => ({ ...state, ...change }));

  function save(change: Partial<AppSettings>) {
    startTransition(async () => {
      patch(change);
      applyLook({ ...current, ...change });
      const result = await updateSettings(change);
      if (result.ok) return;
      applyLook(settings);
      toast(result.error, { tone: "error" });
    });
  }

  return { current, save };
}
