"use client";

import { startTransition, useOptimistic } from "react";
import { SegmentedControl } from "@/components/SegmentedControl";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { KIND_LABELS, TRADING_MODES, type TradingMode } from "@/lib/trading";
import { updateSettings } from "@/server/actions/settings";

/** Paper or live: the same page over other trades. It stays as it was left, on every device. */
export function ModeSwitch({ mode }: { mode: TradingMode }) {
  const toast = useToast();
  const [shown, show] = useOptimistic(mode);

  function change(next: TradingMode) {
    startTransition(async () => {
      show(next);
      const result = await updateSettings({ tradingMode: next });
      if (!result.ok) return toast(result.error, { tone: "error" });
      pressField();
    });
  }

  return (
    <SegmentedControl
      small
      name="trading-mode"
      legend="Account"
      hideLegend
      options={TRADING_MODES.map((value) => ({ value, label: KIND_LABELS[value] }))}
      value={shown}
      onChange={change}
      className="w-31 max-[379px]:w-26"
    />
  );
}
