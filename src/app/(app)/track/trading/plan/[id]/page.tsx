import { notFound } from "next/navigation";
import { getPlanDetail } from "@/server/queries";
import { PlanDetail } from "./PlanDetail";
import { SideLook } from "../../SideLook";

export default async function PlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = /^\d+$/.test(id) ? await getPlanDetail(Number(id)) : null;
  if (!view) notFound();
  return (
    <SideLook side="futures_forex">
      <PlanDetail {...view} />
    </SideLook>
  );
}
