import { notFound } from "next/navigation";
import { getHabitDetail } from "@/server/queries";
import { HabitDetailView } from "./HabitDetailView";

export default async function HabitDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const habitId = Number(id);
  if (!Number.isInteger(habitId)) notFound();
  const detail = await getHabitDetail(habitId);
  if (!detail) notFound();
  return <HabitDetailView {...detail} />;
}
