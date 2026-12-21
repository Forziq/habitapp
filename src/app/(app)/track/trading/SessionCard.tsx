"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/Button";
import { Card, SectionLabel } from "@/components/Card";
import { BIAS_LABELS, MOOD_LABELS } from "@/lib/trading";
import type { SessionView } from "@/server/services/trading";
import { SessionSheet } from "./SessionSheet";

/** "Bias: long · Mood: 4 (good) · 1 of 3 trades" */
export function sessionLine(session: SessionView): string {
  return [
    session.bias && `Bias: ${BIAS_LABELS[session.bias].toLowerCase()}`,
    session.mood && `Mood: ${session.mood} (${MOOD_LABELS[session.mood].toLowerCase()})`,
    session.maxTrades ? `${session.trades} of ${session.maxTrades} trades` : `${session.trades} ${session.trades === 1 ? "trade" : "trades"} logged`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** A day's session plan. children: buttons before the one that edits it. */
export function SessionCard({ session, title, trailing, children }: { session: SessionView; title: string; trailing?: ReactNode; children?: ReactNode }) {
  const [planning, setPlanning] = useState(false);
  return (
    <Card as="section" aria-label={title} className="space-y-3 p-4">
      <SectionLabel trailing={trailing}>{title}</SectionLabel>
      {session.plan ? <p className="whitespace-pre-line break-words">{session.plan}</p> : <p className="text-ink-2">No plan written yet.</p>}
      <p className="text-small text-ink-2">{sessionLine(session)}</p>
      <div>
        <div className="flex flex-wrap gap-2">
          {children}
          <Button variant="quiet" onClick={() => setPlanning(true)}>{session.plan ? "Edit session" : "Plan the session"}</Button>
        </div>
        <SessionSheet open={planning} onClose={() => setPlanning(false)} session={session} />
      </div>
    </Card>
  );
}
