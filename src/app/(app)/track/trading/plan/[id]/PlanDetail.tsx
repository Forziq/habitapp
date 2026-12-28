"use client";

import { CalendarDays, ChartCandlestick, Pencil, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { ListGroup } from "@/components/ListGroup";
import { Menu } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { fullDate, shortDate } from "@/lib/dates";
import { isMissedPlan, KIND_LABELS, PRICE_AFTER_LABELS, SIDE_LABELS, SOURCE_LABELS, tradeName } from "@/lib/trading";
import { addPlanComment, deletePlan, planScreenshotUploadUrl, updatePlan } from "@/server/actions/trading";
import type { PlanView } from "@/server/services/trade-plans";
import type { TradeRow, TradingLists } from "@/server/services/trading";
import { CoachSection } from "../../Coach";
import { CommentsCard } from "../../Comments";
import { PickSetup } from "../../PickSetup";
import { PlanFacts, PlanWords } from "../../PlanFacts";
import { PlanSheet } from "../../PlanForm";
import { PlanStatusButtons } from "../../PlanStatus";
import { TradeListRow } from "../../rows";
import { ScreenshotsCard } from "../../Screenshots";
import { TradeSheet } from "../../TradeForm";

type Props = { today: string; plan: PlanView; lists: TradingLists; /** Trades it could be linked to. */ linkable: TradeRow[]; /** What belongs with it in Brain and elsewhere. */ linked: ReactNode };

/** One planned trade: what became of it, what was planned, and Claude's review if it never was a trade. */
export function PlanDetail({ today, plan, lists, linkable, linked }: Props) {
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
    toast("Linked, the plan is on the trade now");
  }

  async function remove() {
    setRemoving(false);
    const result = await deletePlan(plan.id);
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast("Plan removed");
    router.push("/track/trading");
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={tradeName(plan, "Planned trade")}
        back={{ href: "/track/trading", label: SIDE_LABELS.futures_forex }}
        subtitle={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            Planned for {fullDate(plan.day)} · {SOURCE_LABELS[plan.source]}
            {plan.kind !== "live" && <Badge tone="dashed">{KIND_LABELS[plan.kind]}</Badge>}
          </span>
        }
        actions={
          <>
            <IconButton label="Edit plan" onClick={() => setEditing(true)} icon={<Pencil aria-hidden strokeWidth={1.8} className="size-4.5" />} />
            <Menu
              label="More"
              items={[
                { label: "Open the day", icon: CalendarDays, onSelect: () => router.push(day) },
                { label: "Remove plan", icon: Trash2, tone: "danger", onSelect: () => setRemoving(true) },
              ]}
            />
          </>
        }
      />

      <div className="flex flex-col gap-6 desk:grid desk:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] desk:items-start">
        <div className="flex min-w-0 flex-col gap-6 max-desk:contents">
          <ScreenshotsCard shots={screenshots} link={() => planScreenshotUploadUrl(plan.id, false)} afterLink={() => planScreenshotUploadUrl(plan.id, true)} className="max-desk:order-3" />
          {plan.tradeId === null && (
            <div className="max-desk:order-4">
              <CoachSection job={{ type: "review_plan", targetId: plan.id }} review={plan} waiting={isMissedPlan(plan.status) ? "No review yet." : "Queued once the plan is Not filled or Skipped. A filled one is reviewed with its trade."} />
            </div>
          )}
          <div className="max-desk:order-5"><CommentsCard source={{ type: "plan", id: plan.id }} comments={plan.comments} onAdd={(body) => addPlanComment(plan.id, body)} /></div>
          <div className="max-desk:order-6">{linked}</div>
        </div>

        <div className="flex min-w-0 flex-col gap-6 max-desk:contents">
          <Card as="section" hero aria-label="Plan" className="flex flex-col gap-4 p-5 max-desk:order-1 desk:p-7"><PlanWords plan={plan} /></Card>
          <Section label="What happened" title={plan.overdue ? "What happened?" : "Status"} node="filled" className="max-desk:order-1">
            <Card className="flex flex-col gap-4 p-5">
              <PlanStatusButtons plan={row} lists={lists} ask={plan.overdue} />
              {(plan.reason || plan.priceAfter) && <p className="text-sm text-ink-2 wrap-anywhere">{[plan.reason, plan.priceAfter && PRICE_AFTER_LABELS[plan.priceAfter].toLowerCase()].filter(Boolean).join(", then ")}</p>}
              {plan.tradeId !== null ? (
                <Button variant="quiet" href={`/track/trading/${plan.tradeId}`}>Open the trade</Button>
              ) : (
                <div className="flex flex-wrap gap-3">
                  {plan.status === "filled" && <Button onClick={() => setLogging(true)} className="flex-1">Log the trade</Button>}
                  <Button variant="quiet" onClick={() => setLinking(true)} className="flex-1">Link a trade</Button>
                </div>
              )}
            </Card>
          </Section>
          {!plan.setup && <PickSetup setups={lists.setups} onPick={(setup) => updatePlan({ id: plan.id, setup })} className="max-desk:order-1" />}
          <Section label="Numbers" className="max-desk:order-2"><Card className="p-5"><PlanFacts plan={plan} /></Card></Section>
        </div>
      </div>

      <PlanSheet open={editing} onClose={() => setEditing(false)} lists={lists} day={plan.day} today={today} kind={plan.kind} plan={plan} />
      <TradeSheet open={logging} onClose={() => setLogging(false)} lists={lists} kind={row.kind} plan={row} onCreated={(id) => router.push(`/track/trading/${id}`)} />
      <Sheet open={linking} onClose={() => setLinking(false)} title="Link a trade" heading="Which trade was it?" intro={`${tradeName(plan, "Planned trade")}, ${shortDate(plan.day)}`}>
        {linkable.length === 0 ? (
          <EmptyState icon={ChartCandlestick} title="No trades to link" message="Log it, or import it first." className="py-6" />
        ) : (
          <ListGroup label="Trades">{linkable.map((trade) => <TradeListRow key={trade.id} trade={trade} showDay onClick={() => link(trade.id)} />)}</ListGroup>
        )}
      </Sheet>
      <ConfirmSheet open={removing} title="Remove this plan?" message={plan.tradeId === null ? "It leaves the journal." : "It leaves the journal, and its reasons, comments and screenshots leave the trade. The trade stays."} confirmLabel="Remove" onConfirm={remove} onCancel={() => setRemoving(false)} />
    </div>
  );
}
