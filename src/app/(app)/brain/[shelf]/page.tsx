import { notFound } from "next/navigation";
import { BRAIN_ICONS } from "@/components/brain-icons";
import { EmptyState } from "@/components/EmptyState";
import { kindOfShelf } from "@/lib/brain";
import { getShelfView } from "@/server/queries";
import { LessonCard } from "../Notes";

const PICK = { lesson: "Pick a lesson", idea: "Pick an idea", memory: "Pick a memory" };

/** Desktop: what stands beside the list until something is opened. */
export default async function ShelfPage({ params }: { params: Promise<{ shelf: string }> }) {
  const kind = kindOfShelf((await params).shelf);
  if (!kind) notFound();
  const { items, waiting, lesson } = await getShelfView(kind);
  if (items.length + waiting.length === 0) return null;
  return <div className="max-desk:hidden">{lesson ? <LessonCard lesson={lesson} /> : <EmptyState icon={BRAIN_ICONS[kind]} title={PICK[kind]} className="py-32" />}</div>;
}
