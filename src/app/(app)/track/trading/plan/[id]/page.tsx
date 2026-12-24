import { notFound } from "next/navigation";
import { getPlanDetail } from "@/server/queries";
import { PlanDetail } from "./PlanDetail";
import { RecordLinks } from "../../../../brain/RecordLinks";
import { SideLook } from "../../SideLook";

export default async function PlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = /^\d+$/.test(id) ? await getPlanDetail(Number(id)) : null;
  if (!view) notFound();
  return (
    <SideLook side="futures_forex">
      <PlanDetail {...view} linked={<RecordLinks type="plan" id={view.plan.id} />} />
    </SideLook>
  );
}
