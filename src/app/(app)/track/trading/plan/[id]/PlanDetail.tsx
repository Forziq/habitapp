"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/Button";
import { Card, SectionLabel } from "@/components/Card";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { EmptyState } from "@/components/EmptyState";
import { ListGroup } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { fullDate } from "@/lib/dates";
import { isMissedPlan, KIND_LABELS, SOURCE_LABELS, tradeName } from "@/lib/trading";
import { addPlanComment, deletePlan, planScreenshotUploadUrl, updatePlan } from "@/server/actions/trading";
import type { PlanView } from "@/server/services/trade-plans";
import type { TradeRow, TradingLists } from "@/server/services/trading";
import { CoachSection } from "../../Coach";
import { CommentsCard } from "../../Comments";
import { PlanFacts } from "../../PlanFacts";
import { PlanSheet } from "../../PlanForm";
import { PlanStatusButtons } from "../../PlanStatus";
import { TradeListRow } from "../../rows";
import { ScreenshotsCard } from "../../Screenshots";
import { TradeSheet } from "../../TradeForm";

type Props = { today: string; plan: PlanView; lists: TradingLists; /** Trades it could be linked to. */ linkable: TradeRow[] };

/** One planned trade: what became of it, what was planned, and Claude's review if it never was a trade. */
export function PlanDetail({ today, plan, lists, linkable }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [logging, setLogging] = useState(false);
  const [linking, setLinking] = useState(false);
  const [removing, setRemoving] = useState(false);
  const { screenshots, ...details } = plan;
  const row = { ...details, screenshots: screenshots.length, reviewed: plan.coach !== null };
  const day = `/track/trading/day/${plan.day}`;

  async function link(tradeId: number) {
    setLinking(false);
    const result = await updatePlan({ id: plan.id, tradeId });
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast("Linked to the trade");
  }

  async function remove() {
    setRemoving(false);
    const result = await deletePlan(plan.id);
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast("Plan removed");
    router.push("/track/trading");
  }

  return (
    <div className="space-y-5 desk:max-w-3xl">
      <PageHeader
        title={tradeName(plan, "Planned trade")}
        back={{ href: "/track/trading", label: "Trading" }}
        subtitle={`Plan · ${fullDate(plan.day)} · ${SOURCE_LABELS[plan.source]} · ${KIND_LABELS[plan.kind]}`}
      />

      <section aria-label="What happened" className="space-y-1.5">
        <SectionLabel>{plan.overdue ? "What happened?" : "Status"}</SectionLabel>
        <Card className="space-y-3 p-4">
          <PlanStatusButtons plan={row} lists={lists} ask={plan.overdue} />
          {plan.reason && <p className="break-words"><span className="font-semibold">Reason: </span>{plan.reason}</p>}
          <div className="flex flex-wrap gap-2">
            {plan.tradeId !== null ? (
              <Button href={`/track/trading/${plan.tradeId}`}>Open the trade</Button>
            ) : (
              <>
                {plan.status === "filled" && <Button onClick={() => setLogging(true)}>Log the trade</Button>}
                <Button variant="quiet" onClick={() => setLinking(true)}>Link a trade in the journal</Button>
              </>
            )}
            <Button variant="quiet" href={day}>Open the day</Button>
          </div>
        </Card>
      </section>

      <Card as="section" aria-label="Plan" className="space-y-4 p-4">
        <PlanFacts plan={plan} />
        <Button variant="quiet" onClick={() => setEditing(true)}>Edit plan</Button>
      </Card>

      <ScreenshotsCard shots={screenshots} link={() => planScreenshotUploadUrl(plan.id, false)} afterLink={() => planScreenshotUploadUrl(plan.id, true)} />
      <CommentsCard comments={plan.comments} onAdd={(body) => addPlanComment(plan.id, body)} />
      {plan.tradeId === null && (
        <CoachSection coach={plan.coach} queued={plan.reviewQueued} waiting={isMissedPlan(plan.status) ? "No review yet." : "Queued once the plan is Not filled or Skipped. A filled one is reviewed with its trade."} />
      )}

      <Button variant="danger" onClick={() => setRemoving(true)}>Remove plan</Button>

      <PlanSheet open={editing} onClose={() => setEditing(false)} lists={lists} day={plan.day} today={today} plan={plan} />
      <TradeSheet open={logging} onClose={() => setLogging(false)} lists={lists} plan={row} onCreated={(id) => router.push(`/track/trading/${id}`)} />
      <Sheet open={linking} onClose={() => setLinking(false)} title="Link a trade">
        {linkable.length === 0 ? (
          <EmptyState title="No trades to link" message="Log it, or import it first." />
        ) : (
          <ListGroup label="Trades">{linkable.map((trade, index) => <TradeListRow key={trade.id} trade={trade} index={Math.min(index, 12)} showDay onClick={() => link(trade.id)} />)}</ListGroup>
        )}
      </Sheet>
      <ConfirmSheet open={removing} title="Remove this plan?" message={plan.tradeId === null ? "It leaves the journal." : "It leaves the journal. The trade stays."} confirmLabel="Remove" onConfirm={remove} onCancel={() => setRemoving(false)} />
    </div>
  );
}
