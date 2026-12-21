"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/Button";
import { Chip } from "@/components/Chip";
import { Field, FieldError } from "@/components/Field";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import {
  PLAN_REASONS,
  PLAN_STATUSES,
  PLAN_STATUS_LABELS,
  PRICE_AFTER,
  PRICE_AFTER_LABELS,
  type MissedPlanStatus,
  type PlanStatus,
  type PriceAfter,
} from "@/lib/trading";
import { keepWaiting, updatePlan } from "@/server/actions/trading";
import type { PlanRow } from "@/server/services/trade-plans";
import type { TradingLists } from "@/server/services/trading";
import { TradeSheet } from "./TradeForm";

/** The optional reason and what price did, for a plan that didn't become a trade. */
export function OutcomeFields({ status, reason, onReason, priceAfter, onPriceAfter }: {
  status: MissedPlanStatus;
  reason: string;
  onReason: (reason: string) => void;
  priceAfter: PriceAfter | null;
  onPriceAfter: (value: PriceAfter | null) => void;
}) {
  return (
    <>
      <div role="group" aria-label="Common reasons">
        <Field id="plan-reason" label="Reason (optional)" maxLength={300} autoComplete="off" value={reason} onChange={(e) => onReason(e.target.value)} />
        <div className="mt-1 flex flex-wrap gap-x-1.5">
          {PLAN_REASONS[status].map((text) => (
            <Chip key={text} kind="choice" selected={reason === text} onClick={() => onReason(reason === text ? "" : text)}>{text}</Chip>
          ))}
        </div>
      </div>
      <div role="group" aria-label="What price did afterwards">
        <p aria-hidden className="text-label text-ink-3">What price did afterwards (optional)</p>
        <div className="flex flex-wrap gap-x-1.5">
          {PRICE_AFTER.map((value) => (
            <Chip key={value} kind="choice" selected={priceAfter === value} onClick={() => onPriceAfter(priceAfter === value ? null : value)}>{PRICE_AFTER_LABELS[value]}</Chip>
          ))}
        </div>
      </div>
    </>
  );
}

const OUTCOME_FORM = "plan-outcome-form";

function OutcomeSheet({ plan, status, onClose, onDone }: { plan: PlanRow; status: MissedPlanStatus | null; onClose: () => void; onDone?: () => void }) {
  return (
    <Sheet open={status !== null} onClose={onClose} title={status ? PLAN_STATUS_LABELS[status] : ""} primaryAction={{ label: "Save", form: OUTCOME_FORM }}>
      {status && <OutcomeForm plan={plan} status={status} onClose={onClose} onDone={onDone} />}
    </Sheet>
  );
}

function OutcomeForm({ plan, status, onClose, onDone }: { plan: PlanRow; status: MissedPlanStatus; onClose: () => void; onDone?: () => void }) {
  const toast = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const [reason, setReason] = useState(plan.status === status ? (plan.reason ?? "") : "");
  const [priceAfter, setPriceAfter] = useState(plan.priceAfter);

  function save(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    start(async () => {
      const result = await updatePlan({ id: plan.id, status, reason: reason.trim() || null, priceAfter });
      if (!result.ok) return setError(result.error);
      toast(`${PLAN_STATUS_LABELS[status]}, queued for Claude's review`);
      onClose();
      onDone?.();
    });
  }

  return (
    <form id={OUTCOME_FORM} onSubmit={save} className="space-y-4">
      {error && <FieldError>{error}</FieldError>}
      <OutcomeFields status={status} reason={reason} onReason={setReason} priceAfter={priceAfter} onPriceAfter={setPriceAfter} />
    </form>
  );
}

/**
 * A plan's statuses as buttons. Filled opens the trade form with the plan's details; Not filled and
 * Skipped ask for a reason, which can stay empty. ask: the plan's day is over, so it's a question.
 */
export function PlanStatusButtons({ plan, lists, ask = false, onDone }: { plan: PlanRow; lists: TradingLists; ask?: boolean; onDone?: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [ending, setEnding] = useState<MissedPlanStatus | null>(null);
  const [filling, setFilling] = useState(false);

  function run(action: () => ReturnType<typeof keepWaiting>, done: string) {
    if (pending) return;
    start(async () => {
      const result = await action();
      if (!result.ok) return void toast(result.error, { tone: "error" });
      toast(done);
      onDone?.();
    });
  }

  function choose(status: PlanStatus) {
    if (status === "not_filled" || status === "skipped") setEnding(status);
    else if (status === "filled") {
      if (plan.tradeId === null) setFilling(true);
    } else run(() => updatePlan({ id: plan.id, status }), PLAN_STATUS_LABELS[status]);
  }

  // One element, so the closed sheets take no room in the card around it.
  return (
    <div>
      {ask ? (
        <div className="flex flex-wrap gap-2">
          {(["filled", "not_filled", "skipped"] as const).map((status) => (
            <Button key={status} variant="quiet" disabled={pending} onClick={() => choose(status)}>{PLAN_STATUS_LABELS[status]}</Button>
          ))}
          <Button variant="quiet" disabled={pending} onClick={() => run(() => keepWaiting(plan.id), "Moved to today")}>Still waiting</Button>
        </div>
      ) : (
        <div role="group" aria-label="Status" className="flex flex-wrap gap-x-1.5">
          {PLAN_STATUSES.map((status) => (
            <Chip key={status} kind="choice" selected={plan.status === status} onClick={() => choose(status)}>{PLAN_STATUS_LABELS[status]}</Chip>
          ))}
        </div>
      )}
      <OutcomeSheet plan={plan} status={ending} onClose={() => setEnding(null)} onDone={onDone} />
      <TradeSheet open={filling} onClose={() => setFilling(false)} lists={lists} plan={plan} onCreated={(id) => router.push(`/track/trading/${id}`)} />
    </div>
  );
}
