import { notFound } from "next/navigation";
import { getGoalView } from "@/server/queries";
import { GoalScreen } from "./GoalScreen";

export default async function GoalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = /^\d+$/.test(id) ? await getGoalView(Number(id)) : null;
  if (!view) notFound();
  return <GoalScreen {...view} />;
}
