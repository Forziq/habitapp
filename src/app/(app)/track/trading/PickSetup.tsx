"use client";

import { startTransition, useOptimistic } from "react";
import { Card } from "@/components/Card";
import { Chip } from "@/components/Chip";
import { Section } from "@/components/Section";
import { useToast } from "@/components/Toast";
import type { ActionResult } from "@/server/actions/result";
import type { TradingLists } from "@/server/services/trading";

/** The setups to pick from in one tap, while a trade or plan names none. Its conditions can't be checked without one. */
export function PickSetup({ setups, onPick, className }: { setups: TradingLists["setups"]; onPick: (setup: string) => Promise<ActionResult>; className?: string }) {
  const toast = useToast();
  const [picked, setPicked] = useOptimistic<string | null>(null);
  if (setups.length === 0) return null;

  function pick(name: string) {
    startTransition(async () => {
      setPicked(name);
      const result = await onPick(name);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  return (
    <Section label="Setup" title="Pick the setup" className={className}>
      <Card className="flex flex-wrap gap-2 p-5">
        {setups.map((setup) => <Chip key={setup.id} selected={picked === setup.name} onClick={() => pick(setup.name)} className="shrink! whitespace-normal! py-2 text-left wrap-anywhere">{setup.name}</Chip>)}
      </Card>
    </Section>
  );
}
