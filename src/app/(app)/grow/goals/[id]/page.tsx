import { notFound } from "next/navigation";
import { getGoalView } from "@/server/queries";
import { RecordLinks } from "../../../brain/RecordLinks";
import { GoalScreen } from "./GoalScreen";

export default async function GoalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = /^\d+$/.test(id) ? await getGoalView(Number(id)) : null;
  if (!view) notFound();
  return (
    <div className="flex flex-col gap-6">
      <GoalScreen {...view} />
      <RecordLinks type="goal" id={view.goal.id} />
    </div>
  );
}
