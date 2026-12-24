import { notFound } from "next/navigation";
import { getHabitDetail } from "@/server/queries";
import { RecordLinks } from "../../brain/RecordLinks";
import { HabitDetailView } from "./HabitDetailView";

export default async function HabitDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const habitId = Number(id);
  if (!Number.isInteger(habitId)) notFound();
  const detail = await getHabitDetail(habitId);
  if (!detail) notFound();
  return (
    <div className="flex flex-col gap-6">
      <HabitDetailView {...detail} />
      <RecordLinks type="habit" id={habitId} />
    </div>
  );
}
