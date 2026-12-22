"use client";

import { startTransition, useOptimistic } from "react";
import { SegmentedControl } from "@/components/SegmentedControl";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { KIND_LABELS, TRADING_MODES, type TradingMode } from "@/lib/trading";
import { updateSettings } from "@/server/actions/settings";

/** Paper or live: the same page over other trades. It stays as it was left, on every device. */
export function ModeSwitch({ name, mode, className }: { name: string; mode: TradingMode; className?: string }) {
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
      name={name}
      legend="Account"
      hideLegend
      options={TRADING_MODES.map((value) => ({
        value,
        label: (
          <span className="flex items-center gap-2">
            <span aria-hidden className={`size-2 rounded-full ${value === "paper" ? "border-[1.5px] border-dashed border-current" : "bg-current"}`} />
            {KIND_LABELS[value]}
          </span>
        ),
      }))}
      value={shown}
      onChange={change}
      className={className}
    />
  );
}
