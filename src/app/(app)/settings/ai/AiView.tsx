"use client";

import { Sparkles } from "lucide-react";
import { startTransition, useOptimistic, useState } from "react";
import { Badge } from "@/components/Badge";
import { Card } from "@/components/Card";
import { FieldError, fieldClass } from "@/components/Field";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Section } from "@/components/Section";
import { useToast } from "@/components/Toast";
import { Toggle } from "@/components/Toggle";
import { CAP_RANGE, capMicros, formatDollars, type AiStatus } from "@/lib/ai";
import { dayMonth } from "@/lib/dates";
import { setAiSettings } from "@/server/actions/ai";
import { PhoneHeader, Row, RowIcon, RowLabel } from "../ui";

/** The queue is always there and free. OpenRouter is the second way, and isn't shown until the server has a key. */
export function AiView({ status, queued, resets }: { status: AiStatus; queued: number; resets: string }) {
  const toast = useToast();
  const [on, setOn] = useOptimistic(status.on);

  function toggle(next: boolean) {
    startTransition(async () => {
      setOn(next);
      const result = await setAiSettings({ on: next });
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <PhoneHeader title="AI" />
      {status.available && (
        <>
          <Card as="section" hero aria-label="OpenRouter" className="flex flex-col gap-3.5 p-5 desk:p-7">
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-medium">OpenRouter</h2>
                <p className="text-small text-ink-2">Answers at once, costs a little</p>
              </div>
              <Toggle id="openrouter" label="OpenRouter" checked={on} onChange={toggle} />
            </div>
            {on ? <Spent status={status} resets={resets} /> : <p className="text-control text-ink-2">Off. Work waits in the queue for Claude.</p>}
          </Card>
          {on && (
            <>
              <Section label="Limit"><Cap capCents={status.capCents} /></Section>
              <Section label="Model">
                <ListGroup label="Model">
                  <Row>
                    <RowLabel
                      title={status.model ?? "No model yet"}
                      note={!status.model ? "Set OPENROUTER_MODEL on the server" : status.averageMicros === null ? "Set on the server. No jobs run yet" : <>About <span className="mono">{formatDollars(status.averageMicros)}</span> a job. Set on the server</>}
                    />
                  </Row>
                </ListGroup>
              </Section>
            </>
          )}
        </>
      )}
      <Section label="Queue">
        <ListGroup label="Queue">
          <ListRow
            href="/settings/ai/queue"
            prefetch
            leading={<RowIcon Icon={Sparkles} />}
            title={queued === 0 ? "Nothing waiting for Claude" : <><span className="mono">{queued}</span> {queued === 1 ? "job" : "jobs"} waiting for Claude</>}
            subtitle="Say “do all AI tasks” to Claude"
          />
        </ListGroup>
      </Section>
    </div>
  );
}

function Spent({ status: { spentMicros, capCents }, resets }: { status: AiStatus; resets: string }) {
  const cap = capMicros(capCents);
  const reached = spentMicros >= cap;
  return (
    <div>
      <p className="flex flex-wrap items-end gap-x-2">
        <span className="figure-xl leading-none!">{formatDollars(spentMicros)}</span>
        <span className="text-small pb-1.5 text-ink-2">of <span className="mono">{formatDollars(cap)}</span> this month</span>
      </p>
      <div role="img" aria-label={`${formatDollars(spentMicros)} of ${formatDollars(cap)} spent this month`} className="mt-3.5 h-2 overflow-hidden rounded-[4px] bg-track">
        <div className="h-full rounded-[4px] bg-ink" style={{ width: `${Math.min(100, (spentMicros / cap) * 100)}%` }} />
      </div>
      {reached && <p className="text-small mt-3 flex flex-wrap items-center gap-2 text-ink-2"><Badge tone="warn">Limit reached</Badge>Starts again on {dayMonth(resets)}</p>}
    </div>
  );
}

function Cap({ capCents }: { capCents: number }) {
  const toast = useToast();
  const [value, setValue] = useState(String(capCents / 100));
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const cents = Math.round(Number(value.replace(",", ".")) * 100);
    if (!(cents >= CAP_RANGE.min * 100 && cents <= CAP_RANGE.max * 100)) return setError(`Use $${CAP_RANGE.min} to $${CAP_RANGE.max}.`);
    setError(null);
    setValue(String(cents / 100));
    if (cents === capCents) return;
    const result = await setAiSettings({ capCents: cents });
    if (result.ok) toast("Limit saved");
    else setError(result.error);
  }

  return (
    <Card className="flex flex-col gap-3 p-5">
      <div>
        <label htmlFor="ai-cap" className="text-field-label mb-1.5 block">Most in a month</label>
        <span className="relative block">
          <input
            id="ai-cap"
            inputMode="decimal"
            enterKeyHint="done"
            autoComplete="off"
            value={value}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "ai-cap-error" : undefined}
            onChange={(e) => setValue(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className={`${fieldClass} mono pr-12`}
          />
          <span aria-hidden className="absolute right-3.5 top-1/2 -translate-y-1/2 text-sm text-ink-3">$</span>
        </span>
        {error && <FieldError id="ai-cap-error">{error}</FieldError>}
      </div>
      <p className="text-small text-ink-2">At the limit it stops and the queue takes over.</p>
    </Card>
  );
}
