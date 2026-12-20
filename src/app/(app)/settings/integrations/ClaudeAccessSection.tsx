"use client";

import { useState } from "react";
import { Toggle } from "@/components/Toggle";
import { useToast } from "@/components/Toast";
import { CLAUDE_MODULES, MODULE_LABELS, type ClaudeModule } from "@/lib/claude-access";
import { setClaudeAccess } from "@/server/actions/settings";
import { Row, Section } from "../ui";

/** One switch per module. Off, Claude's tools for it refuse; Shortcuts and the app keep working. */
export function ClaudeAccessSection({ modulesOff }: { modulesOff: ClaudeModule[] }) {
  const toast = useToast();
  const [off, setOff] = useState<ReadonlySet<ClaudeModule>>(() => new Set(modulesOff));

  async function change(module: ClaudeModule, on: boolean) {
    const before = off;
    const next = new Set(off);
    if (on) next.delete(module);
    else next.add(module);
    setOff(next);
    const result = await setClaudeAccess(module, on);
    if (!result.ok) {
      setOff(before);
      toast(result.error, { tone: "error" });
    }
  }

  return (
    <Section title="Claude access" note="Switched off, Claude can't read or change that part through MCP. Capture and the AI queue stay open.">
      {CLAUDE_MODULES.map((module) => (
        <Row key={module}>
          <p className="min-w-0 flex-1">{MODULE_LABELS[module]}</p>
          <Toggle id={`claude-${module}`} label={`Claude can use ${MODULE_LABELS[module]}`} checked={!off.has(module)} onChange={(on) => change(module, on)} />
        </Row>
      ))}
    </Section>
  );
}
